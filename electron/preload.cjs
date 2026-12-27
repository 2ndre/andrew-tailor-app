const { contextBridge, ipcRenderer } = require("electron");

const ALLOWED_INVOKE_CHANNELS = new Set([
  "print-html",
  "get-printers",
  "print-raw-network",
  "test-network-printer",
  "schedule-notifications",
  "cancel-notifications",
  "get-pending-notifications",
  "google-auth",
  "set-app-icon",
  "get-branding-status",
  "create-desktop-shortcut",
  "save-image-disk",
  "read-image-base64",
  "save-file-disk",
  "save-gallery-image-desktop",
  "apply-update-files",
  "delete-update-files",
  "get-ota-status",
  "get-app-version",
  "save-and-open-installer",
  "relaunch-app",
  "prevent-sleep",
  "open-external",
  "open-whatsapp",
  "prepare-gallery-whatsapp-desktop",
  "get-desktop-behavior",
  "set-desktop-behavior",
  "update-sync-progress",
  "set-preferred-bluetooth-printer",
  "get-preferred-bluetooth-printer",
  "select-electron-bluetooth-device",
  "get-desktop-hardware-permissions",
  "request-desktop-hardware-permission",
  "consume-pending-desktop-event",
  "consume-fired-desktop-notifications",
  "sync-desktop-alert-snapshot",
  "save-cloud-auth-state",
  "load-cloud-auth-state",
  "clear-cloud-auth-state",
]);

const ALLOWED_SEND_CHANNELS = new Set(["show-notification"]);

const ALLOWED_RECEIVE_CHANNELS = new Set([
  "electron-shortcut",
  "deep-link-action",
  "electron-notification-action",
  "system-resume",
  "system-suspend",
  "trigger-tray-sync",
  "trigger-background-sync-tick",
  "electron-bluetooth-devices",
  "desktop-notification-fired",
]);

const listenerMap = new Map();

contextBridge.exposeInMainWorld("electron", {
  isElectron: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
  },
  ipcRenderer: {
    invoke: (channel, ...args) => {
      if (!ALLOWED_INVOKE_CHANNELS.has(channel)) {
        return Promise.reject(new Error(`Blocked IPC invoke channel: ${channel}`));
      }
      return ipcRenderer.invoke(channel, ...args);
    },
    send: (channel, ...args) => {
      if (!ALLOWED_SEND_CHANNELS.has(channel)) return;
      ipcRenderer.send(channel, ...args);
    },
    on: (channel, listener) => {
      if (!ALLOWED_RECEIVE_CHANNELS.has(channel) || typeof listener !== "function") {
        return;
      }
      if (!listenerMap.has(channel)) {
        listenerMap.set(channel, new Map());
      }
      const channelListeners = listenerMap.get(channel);
      const prevWrapped = channelListeners.get(listener);
      if (prevWrapped) {
        ipcRenderer.removeListener(channel, prevWrapped);
      }
      const wrapped = (_event, ...args) => listener(_event, ...args);
      channelListeners.set(listener, wrapped);
      ipcRenderer.on(channel, wrapped);
    },
    removeListener: (channel, listener) => {
      const channelListeners = listenerMap.get(channel);
      if (!channelListeners) return;
      const wrapped = channelListeners.get(listener);
      if (wrapped) {
        ipcRenderer.removeListener(channel, wrapped);
        channelListeners.delete(listener);
      }
      if (channelListeners.size === 0) {
        listenerMap.delete(channel);
      }
    },
    removeAllListeners: (channel) => {
      if (!ALLOWED_RECEIVE_CHANNELS.has(channel)) return;
      listenerMap.delete(channel);
      ipcRenderer.removeAllListeners(channel);
    },
  },
});
