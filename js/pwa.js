/**
 * PWA Lifecycle Controller
 * - Service Worker registration & non-intrusive update banner
 * - Android/Desktop install prompt handling
 * - iOS Safari standalone install instructions
 * - Network online/offline indicator
 */

(function initPwaController() {
    let deferredInstallPrompt = null;
    let waitingWorker = null;
    let refreshing = false;

    const INSTALL_DISMISS_KEY = 'cpdday_install_banner_dismissed_v2';

    function isStandaloneMode() {
        return (
            window.matchMedia('(display-mode: standalone)').matches ||
            window.navigator.standalone === true
        );
    }

    function isIosSafari() {
        const ua = window.navigator.userAgent || '';
        const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const isWebkit = /WebKit/i.test(ua);
        const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
        return isIos && isWebkit && !isOtherBrowser;
    }

    function updateNetworkUI() {
        const isOnline = navigator.onLine;
        const dotEl = document.getElementById('networkDot');
        const labelEl = document.getElementById('networkLabel');
        const offlineBanner = document.getElementById('offlineBanner');

        if (dotEl) {
            dotEl.className = isOnline
                ? 'w-2 h-2 rounded-full bg-emerald-500'
                : 'w-2 h-2 rounded-full bg-amber-500';
        }
        if (labelEl) {
            labelEl.textContent = isOnline ? 'ออนไลน์' : 'ออฟไลน์';
        }
        if (offlineBanner) {
            offlineBanner.classList.toggle('hidden', isOnline);
        }
    }

    function showUpdateBanner(worker) {
        waitingWorker = worker;
        const banner = document.getElementById('pwaUpdateBanner');
        if (banner) banner.classList.remove('hidden');
    }

    function applyPwaUpdate() {
        if (waitingWorker) {
            waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        }
    }

    function updateInstallButtonsVisibility() {
        const headerBtn = document.getElementById('pwaInstallBtn');
        const banner = document.getElementById('pwaInstallBanner');
        const bannerBtn = document.getElementById('pwaInstallBannerBtn');

        if (isStandaloneMode()) {
            headerBtn?.classList.add('hidden');
            banner?.classList.add('hidden');
            return;
        }

        if (deferredInstallPrompt) {
            headerBtn?.classList.remove('hidden');
            if (bannerBtn) bannerBtn.textContent = 'ติดตั้งแอป';
            if (!localStorage.getItem(INSTALL_DISMISS_KEY)) {
                banner?.classList.remove('hidden');
            }
        } else if (isIosSafari()) {
            headerBtn?.classList.remove('hidden');
            if (bannerBtn) bannerBtn.textContent = 'วิธีติดตั้ง';
            if (!localStorage.getItem(INSTALL_DISMISS_KEY)) {
                banner?.classList.remove('hidden');
            }
        }
    }

    async function triggerInstall() {
        if (deferredInstallPrompt) {
            deferredInstallPrompt.prompt();
            const choice = await deferredInstallPrompt.userChoice;
            if (choice && choice.outcome === 'accepted') {
                deferredInstallPrompt = null;
                document.getElementById('pwaInstallBtn')?.classList.add('hidden');
                document.getElementById('pwaInstallBanner')?.classList.add('hidden');
            }
            return;
        }

        if (isIosSafari() && !isStandaloneMode()) {
            document.getElementById('iosInstallModal')?.classList.remove('hidden');
        }
    }

    function dismissInstallBanner() {
        document.getElementById('pwaInstallBanner')?.classList.add('hidden');
        localStorage.setItem(INSTALL_DISMISS_KEY, '1');
    }

    // Expose helpers globally for inline button handlers
    window.PWA = {
        applyUpdate: applyPwaUpdate,
        triggerInstall: triggerInstall,
        dismissInstallBanner: dismissInstallBanner,
        closeIosModal: () => document.getElementById('iosInstallModal')?.classList.add('hidden')
    };

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        updateInstallButtonsVisibility();
    });

    window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        document.getElementById('pwaInstallBtn')?.classList.add('hidden');
        document.getElementById('pwaInstallBanner')?.classList.add('hidden');
        if (typeof showToast === 'function') {
            showToast('ติดตั้งแอปลงหน้าจอหลักสำเร็จ', 'success');
        }
    });

    window.addEventListener('online', () => {
        updateNetworkUI();
        if (typeof refreshData === 'function') {
            refreshData({ silent: true });
        }
    });

    window.addEventListener('offline', updateNetworkUI);

    document.addEventListener('DOMContentLoaded', () => {
        updateNetworkUI();
        updateInstallButtonsVisibility();
    });

    if ('serviceWorker' in navigator) {
        window.addEventListener('load', async () => {
            try {
                const hadController = Boolean(navigator.serviceWorker.controller);
                const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });

                if (registration.waiting) {
                    showUpdateBanner(registration.waiting);
                }

                registration.addEventListener('updatefound', () => {
                    const newWorker = registration.installing;
                    if (!newWorker) return;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            showUpdateBanner(newWorker);
                        }
                    });
                });

                navigator.serviceWorker.addEventListener('controllerchange', () => {
                    if (!hadController || refreshing) return;
                    refreshing = true;
                    window.location.reload();
                });
            } catch (err) {
                console.warn('ServiceWorker registration skipped:', err);
            }
        });
    }
})();
