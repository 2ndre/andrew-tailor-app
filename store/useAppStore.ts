
import { create } from 'zustand';
import { db, initSettings } from '../db/db';
import { Order, Note, Employee, InventoryItem, Expense, SalesRecord, AppSettings, Customer, HeldOrder, AppNotification, GalleryItem } from '../types';
import { loadSettings, saveSettings as persistSettingsToLocal } from '../services/settingsService';
import { playCancel, playNotification } from '../services/audioService';
import { updateDynamicAppIcon } from '../services/dynamicIconService';

interface DialogState {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm?: (inputValue?: string) => void;
  confirmText?: string;
  onCancel?: () => void;
  cancelText?: string;
  onNeutral?: () => void;
  neutralText?: string;
  variant?: 'danger' | 'success' | 'info';
  inputType?: 'text' | 'password' | 'number';
  inputPlaceholder?: string;
  inputLabel?: string;
  showCancel?: boolean; // New property to force hide/show cancel button
}

interface AppState {
  // Data
  orders: Order[];
  notes: Note[];
  employees: Employee[];
  inventory: InventoryItem[];
  expenses: Expense[];
  sales: SalesRecord[];
  customers: Customer[];
  heldOrders: HeldOrder[]; // Parked orders
  notifications: AppNotification[]; // New State
  galleryItems: GalleryItem[];
  settings: AppSettings;
  dialog: DialogState;
  
  // UI State
  isLoading: boolean;
  isLocked: boolean;
  privacyOpen: boolean;
  termsOpen: boolean;
  aboutOpen: boolean;
  
  // Actions
  loadAllData: (silent?: boolean) => Promise<void>;
  
  addOrder: (order: Order) => Promise<void>;
  updateOrder: (order: Order) => Promise<void>;
  deleteOrder: (id: string) => Promise<void>;
  updateInventory: (items: InventoryItem[]) => Promise<void>;
  updateNote: (note: Note) => Promise<void>; // Added updateNote
  addGalleryItem: (item: GalleryItem) => Promise<void>;
  updateGalleryItem: (item: GalleryItem) => Promise<void>;
  deleteGalleryItem: (id: string) => Promise<void>;
  saveGalleryItems: (items: GalleryItem[]) => Promise<void>;
  updateSettings: (
    settings: Partial<AppSettings>,
    options?: { preserveLastModified?: boolean }
  ) => Promise<void>;
  setLocked: (locked: boolean) => void;
  showDialog: (config: Omit<DialogState, 'isOpen'>) => void;
  hideDialog: () => void;
  setPrivacyOpen: (open: boolean) => void;
  setTermsOpen: (open: boolean) => void;
  setAboutOpen: (open: boolean) => void;

  // Hold Actions
  holdOrder: (order: HeldOrder) => Promise<void>;
  retrieveOrder: (id: string) => Promise<void>;
  deleteHeldOrder: (id: string) => Promise<void>;

  // Notification Actions
  addNotification: (
    notification: AppNotification,
    options?: { silent?: boolean }
  ) => Promise<void>;
  refreshNotification: (
    id: string,
    updates: Partial<AppNotification>,
    options?: { playSound?: boolean }
  ) => Promise<void>;
  markNotificationAsRead: (id: string) => Promise<void>;
  markAllNotificationsAsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  clearAllNotifications: () => Promise<void>;
  
  // Helpers
  checkIfNotificationExists: (targetId: string, subType: string) => boolean;
}

const checkInitialLocked = (): boolean => {
  const settings = loadSettings();
  const pin = settings.pin;
  if (!pin) return false;

  const wasLocked = localStorage.getItem('andrew_app_is_locked') === 'true';
  if (wasLocked) return true;

  const autoLockTimeout = settings.autoLockTimeout || 2; // in minutes
  const lastInteraction = Number(localStorage.getItem('andrew_last_interaction')) || 0;
  if (autoLockTimeout > 0 && lastInteraction > 0) {
    const timeoutMs = autoLockTimeout * 60 * 1000;
    if (Date.now() - lastInteraction > timeoutMs) {
      return true;
    }
  }
  return false;
};

const safeTimestamp = (value?: string): number => {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

export const useAppStore = create<AppState>((set, get) => ({
  orders: [],
  notes: [],
  employees: [],
  inventory: [],
  expenses: [],
  sales: [],
  customers: [],
  heldOrders: [],
  notifications: [],
  galleryItems: [],
  settings: loadSettings(),
  dialog: { isOpen: false, title: '', message: '', variant: 'info' },
  isLoading: true,
  isLocked: checkInitialLocked(),
  privacyOpen: false,
  termsOpen: false,
  aboutOpen: false,

  loadAllData: async (silent = false) => {
    if (!silent) set({ isLoading: true });
    try {
        const [orders, notes, employees, inventory, expenses, sales, customers, heldOrders, notifications, galleryItems, dbSettings] = await Promise.all([
            db.orders.toArray(),
            db.notes.toArray(),
            db.employees.toArray(),
            db.inventory.toArray(),
            db.expenses.toArray(),
            db.sales.toArray(),
            db.customers.toArray(), // Added customers
            db.heldOrders.toArray(),
            db.notifications.toArray(),
            db.galleryItems ? db.galleryItems.toArray().catch(() => [] as GalleryItem[]) : Promise.resolve([] as GalleryItem[]),
            initSettings(get().settings)
        ]);
        
        set({
            orders: orders.sort((a, b) => safeTimestamp(b.receivedDate) - safeTimestamp(a.receivedDate)),
            notes,
            employees,
            inventory,
            expenses,
            sales,
            customers, // Added customers here
            heldOrders,
            notifications: notifications.sort((a, b) => safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt)),
            galleryItems: (galleryItems || []).sort((a, b) => safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt)),
            settings: dbSettings || get().settings,
            isLoading: false
        });

        const activeSettings = (dbSettings || get().settings) as AppSettings & { shopLogo?: string };
        const iconUrl = activeSettings.shopLogo || activeSettings.logo;
        if (iconUrl) {
          updateDynamicAppIcon(iconUrl, activeSettings.appName || 'أندرو');
        }
    } catch (e) {
        console.error("Failed to load DB", e);
        set({ isLoading: false });
    }
  },

  addOrder: async (order) => {
      const entry = { ...order, lastModified: new Date().toISOString(), isDeleted: false };
      await db.orders.put(entry);
      set(state => ({ orders: [entry, ...state.orders.filter(o => o.id !== entry.id)] }));
  },

  updateOrder: async (order) => {
      const entry = { ...order, lastModified: new Date().toISOString() };
      await db.orders.put(entry);
      set(state => ({ orders: state.orders.map(o => o.id === order.id ? entry : o) }));
  },

  deleteOrder: async (id) => {
      const item = await db.orders.get(id);
      if (item) {
          const updated = { ...item, isDeleted: true, lastModified: new Date().toISOString() };
          await db.orders.put(updated);
          set(state => ({ orders: state.orders.map(o => o.id === id ? updated : o) }));
      }
  },

  updateInventory: async (items) => {
      const now = new Date().toISOString();
      const updatedItems = items.map(item => ({ ...item, lastModified: item.lastModified || now }));
      await db.inventory.bulkPut(updatedItems);
      set({ inventory: updatedItems });
  },

  updateNote: async (note) => {
      const entry = { ...note, lastModified: new Date().toISOString() };
      await db.notes.put(entry);
      set(state => ({ notes: state.notes.map(n => n.id === note.id ? entry : n) }));
  },

  addGalleryItem: async (item) => {
      const now = new Date().toISOString();
      const entry: GalleryItem = { ...item, lastModified: now, isDeleted: false };
      await db.galleryItems.put(entry);
      set(state => ({
          galleryItems: [entry, ...state.galleryItems.filter(g => g.id !== entry.id)]
              .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      }));
  },

  updateGalleryItem: async (item) => {
      const entry: GalleryItem = { ...item, lastModified: new Date().toISOString() };
      await db.galleryItems.put(entry);
      set(state => ({
          galleryItems: state.galleryItems.map(g => g.id === item.id ? entry : g)
      }));
  },

  deleteGalleryItem: async (id) => {
      const item = await db.galleryItems.get(id);
      if (item) {
          const updated: GalleryItem = { ...item, isDeleted: true, lastModified: new Date().toISOString() };
          await db.galleryItems.put(updated);
          set(state => ({
              galleryItems: state.galleryItems.map(g => g.id === id ? updated : g)
          }));
      }
  },

  saveGalleryItems: async (items) => {
      const now = new Date().toISOString();
      const updated = items.map(g => ({ ...g, lastModified: g.lastModified || now }));
      await db.transaction('rw', db.galleryItems, async () => {
          await db.galleryItems.clear();
          if (updated.length > 0) {
              await db.galleryItems.bulkPut(updated);
          }
      });
      set({
          galleryItems: [...updated].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      });
  },

  updateSettings: async (newSettings, options) => {
      const current = get().settings;
      const merged = { ...current, ...newSettings };
      const now = new Date().toISOString();
      const settingsWithTime = options?.preserveLastModified
        ? { ...merged, ...(current.lastModified ? { lastModified: current.lastModified } : {}) }
        : { ...merged, lastModified: now };
      persistSettingsToLocal(settingsWithTime); // Sync with LocalStorage immediately before async DB write
      const isPinEmpty = !settingsWithTime.pin;
      if (isPinEmpty) {
          localStorage.setItem('andrew_app_is_locked', 'false');
      }
      set({ 
          settings: settingsWithTime,
          ...(isPinEmpty ? { isLocked: false } : {})
      });
      await db.settings.put(settingsWithTime, 1).catch((err) => {
        console.warn("Failed to persist settings in IndexedDB:", err);
      });

      const prevTyped = current as AppSettings & { shopLogo?: string };
      const typedSettings = settingsWithTime as AppSettings & { shopLogo?: string };
      const prevIconUrl = prevTyped.shopLogo || current.logo;
      const iconUrl = typedSettings.shopLogo || settingsWithTime.logo;
      const brandingChanged =
        prevIconUrl !== iconUrl || prevTyped.appName !== settingsWithTime.appName;
      if (iconUrl && brandingChanged) {
        updateDynamicAppIcon(iconUrl, settingsWithTime.appName || 'أندرو');
      }
  },

  setLocked: (locked) => {
    localStorage.setItem('andrew_app_is_locked', locked ? 'true' : 'false');
    set({ isLocked: locked });
  },

  showDialog: (config) => set({ dialog: { ...config, isOpen: true } }),
  hideDialog: () => {
    set(state => ({ dialog: { ...state.dialog, isOpen: false } }));
  },

  setPrivacyOpen: (open) => set({ privacyOpen: open }),
  setTermsOpen: (open) => set({ termsOpen: open }),
  setAboutOpen: (open) => set({ aboutOpen: open }),

  // --- Hold Logic ---
  holdOrder: async (order) => {
      const entry = { ...order, lastModified: new Date().toISOString(), isDeleted: false };
      await db.heldOrders.put(entry);
      set(state => ({ heldOrders: [entry, ...state.heldOrders.filter(h => h.id !== entry.id)] }));
  },

  retrieveOrder: async (id) => {
      // SOFT DELETE from held, UI will filter it
      const item = await db.heldOrders.get(id);
      if (item) {
          const updated = { ...item, isDeleted: true, lastModified: new Date().toISOString() };
          await db.heldOrders.put(updated);
          set(state => ({ heldOrders: state.heldOrders.map(h => h.id === id ? updated : h) }));
      }
  },

  deleteHeldOrder: async (id) => {
      const item = await db.heldOrders.get(id);
      if (item) {
          const updated = { ...item, isDeleted: true, lastModified: new Date().toISOString() };
          await db.heldOrders.put(updated);
          set(state => ({ heldOrders: state.heldOrders.map(h => h.id === id ? updated : h) }));
      }
  },

  // --- Notification Logic ---
  addNotification: async (notification, options) => {
      // Check for logical duplicates to prevent concurrent duplicate generation
      const existingLogical = get().notifications.find(n => 
          n.targetId === notification.targetId && 
          n.subType === notification.subType && 
          !n.isDeleted && 
          !n.isRead
      );
      if (existingLogical) return;

      const newNotification = { 
          ...notification, 
          lastModified: new Date().toISOString() 
      };

      // Play eye-catching attention-grabbing notification sound if enabled (skip for silent background hydration)
      const currentSettings = get().settings;
      if (
        options?.silent !== true &&
        currentSettings?.enableSounds !== false &&
        currentSettings?.enableNotificationSounds !== false
      ) {
        playNotification();
      }

      // Optimistic state update to immediately block concurrent duplicates
      set(state => ({ 
          notifications: [newNotification, ...state.notifications.filter(n => n.id !== newNotification.id)]
              .sort((a, b) => safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt))
      }));

      // Persist to database
      await db.notifications.put(newNotification).catch(() => {});
  },

  refreshNotification: async (id, updates, options) => {
      const updatedFields = {
          ...updates,
          lastModified: new Date().toISOString(),
      };
      const currentSettings = get().settings;
      const soundAllowed =
        currentSettings?.enableSounds !== false &&
        currentSettings?.enableNotificationSounds !== false;
      if (options?.playSound !== false && soundAllowed) {
          playNotification();
      }

      set(state => ({
          notifications: state.notifications
              .map(n => (n.id === id ? { ...n, ...updatedFields } : n))
              .sort((a, b) => safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt))
      }));

      const existing = await db.notifications.get(id);
      if (existing) {
          await db.notifications.update(id, updatedFields);
      }
  },

  markNotificationAsRead: async (id) => {
      const notif = await db.notifications.get(id);
      if (notif) {
          const updatedFields = { isRead: true, lastModified: new Date().toISOString() };
          await db.notifications.update(id, updatedFields);
          set(state => ({
              notifications: state.notifications.map(n => n.id === id ? { ...n, ...updatedFields } : n)
          }));
      }
  },

  markAllNotificationsAsRead: async () => {
      const lastModified = new Date().toISOString();
      const currentNotifications = get().notifications.filter(n => !n.isRead);
      if (currentNotifications.length === 0) return;
      
      const updatedNotifications = currentNotifications.map(n => ({ ...n, isRead: true, lastModified }));
      await db.notifications.bulkPut(updatedNotifications);
      set(state => ({
          notifications: state.notifications.map(n => {
              const wasUpdated = updatedNotifications.find(un => un.id === n.id);
              return wasUpdated ? wasUpdated : n;
          })
      }));
  },

  deleteNotification: async (id) => {
      const notif = await db.notifications.get(id);
      if (notif) {
          const updatedFields = { isRead: true, isDeleted: true, lastModified: new Date().toISOString() };
          await db.notifications.update(id, updatedFields);
          set(state => ({ 
              notifications: state.notifications.map(n => n.id === id ? { ...n, ...updatedFields } : n)
          }));
      }
  },

  clearAllNotifications: async () => {
      const lastModified = new Date().toISOString();
      const updatedNotifications = get().notifications.map(n => ({ ...n, isRead: true, isDeleted: true, lastModified }));
      await db.notifications.bulkPut(updatedNotifications);
      set({ notifications: updatedNotifications });
  },
  
  checkIfNotificationExists: (targetId: string, subType: string) => {
      // Check memory state first for speed
      return get().notifications.some(n => !n.isDeleted && n.targetId === targetId && n.subType === subType && !n.isRead);
  }
}));
