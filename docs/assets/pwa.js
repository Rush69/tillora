"use strict";
/* Tillora PWA: daftarkan service worker + tampilkan tombol Install
   hanya saat browser benar-benar menawarkan prompt instalasi. */
(function () {
  let deferredInstallPrompt = null;
  const installButtons = () => Array.from(document.querySelectorAll("[data-install-app]"));
  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  function setInstallVisible(visible) {
    installButtons().forEach((button) => {
      button.hidden = !visible || isStandalone();
    });
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    setInstallVisible(true);
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    setInstallVisible(false);
    if (window.TL && typeof window.TL.toast === "function") {
      window.TL.toast("Tillora sudah terpasang. Buka dari launcher ya.");
    }
  });

  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-install-app]");
    if (!button || !deferredInstallPrompt) return;
    button.disabled = true;
    try {
      await deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
    } catch (_) {
      /* Prompt yang gagal/ditolak tidak boleh mengganggu kasir. */
    } finally {
      deferredInstallPrompt = null;
      button.disabled = false;
      setInstallVisible(false);
    }
  });

  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => {
        /* PWA gagal daftar: aplikasi web tetap jalan seperti biasa. */
      });
    });
  }

  setInstallVisible(false);
})();
