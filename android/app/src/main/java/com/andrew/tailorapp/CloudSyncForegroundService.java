package com.andrew.tailorapp;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class CloudSyncForegroundService extends Service {
    private static final String TAG = "AndrewCloudSyncFGS";

    public static final String ACTION_START_JS_HOLD = "com.andrew.tailorapp.ACTION_START_JS_HOLD";
    public static final String ACTION_STOP_HOLD = "com.andrew.tailorapp.ACTION_STOP_HOLD";
    public static final String ACTION_RUN_NATIVE_SYNC = "com.andrew.tailorapp.ACTION_RUN_NATIVE_SYNC";

    private static final String EXTRA_PROGRESS = "progress";
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_MESSAGE = "message";
    private static final String EXTRA_IS_ERROR = "isError";
    private static final String EXTRA_IS_DEFERRED = "isDeferred";
    private static final String EXTRA_WIFI_ONLY = "wifiOnly";
    private static final String EXTRA_SHOW_PROGRESS = "showProgress";

    private static volatile boolean isServiceRunning = false;
    private static volatile boolean isJsHoldActive = false;
    private static final AtomicBoolean isNativeSyncRunning = new AtomicBoolean(false);

    private volatile boolean isServiceCancelled = false;
    private volatile boolean isForegroundStarted = false;
    private ExecutorService syncExecutor;
    private PowerManager.WakeLock wakeLock;

    public static void startOrUpdateJsHold(
        Context context,
        int progress,
        String title,
        String message
    ) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        int pct = Math.max(0, Math.min(100, progress));
        prefs.edit()
            .putBoolean("js_sync_active", true)
            .putInt("js_sync_last_progress", pct)
            .apply();
        isJsHoldActive = true;

        if (isNativeSyncRunning.get()) {
            return;
        }

        try {
            Intent intent = new Intent(appCtx, CloudSyncForegroundService.class);
            intent.setAction(ACTION_START_JS_HOLD);
            intent.putExtra(EXTRA_PROGRESS, pct);
            intent.putExtra(EXTRA_TITLE, title != null ? title : "⚡ أندرو • المزامنة السحابية الذكية");
            intent.putExtra(EXTRA_MESSAGE, message != null ? message : "");
            ContextCompat.startForegroundService(appCtx, intent);
        } catch (Exception e) {
            Log.w(TAG, "Unable to promote JS sync hold to ForegroundService; using notification directly", e);
            BackgroundNotificationPlugin.showSyncProgressNotification(
                appCtx,
                pct,
                title,
                message,
                true,
                false,
                false
            );
        }
    }

    public static void stopJsHoldAndNotify(
        Context context,
        int progress,
        String title,
        String message,
        boolean isError,
        boolean isDeferred
    ) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        prefs.edit().putBoolean("js_sync_active", false).apply();
        isJsHoldActive = false;

        if (isNativeSyncRunning.get()) {
            return;
        }

        if (isServiceRunning) {
            try {
                Intent intent = new Intent(appCtx, CloudSyncForegroundService.class);
                intent.setAction(ACTION_STOP_HOLD);
                intent.putExtra(EXTRA_PROGRESS, progress);
                intent.putExtra(EXTRA_TITLE, title != null ? title : "");
                intent.putExtra(EXTRA_MESSAGE, message != null ? message : "");
                intent.putExtra(EXTRA_IS_ERROR, isError);
                intent.putExtra(EXTRA_IS_DEFERRED, isDeferred);
                appCtx.startService(intent);
                return;
            } catch (Exception ignored) {}
        }

        BackgroundNotificationPlugin.showSyncProgressNotification(
            appCtx,
            progress,
            title,
            message,
            false,
            isError,
            isDeferred
        );
    }

    public static void startNativeSync(
        Context context,
        boolean wifiOnly,
        boolean showProgress
    ) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        prefs.edit()
            .putBoolean("js_sync_active", false)
            .putBoolean("pending_upload", true)
            .putBoolean("force_sync_now", true)
            .apply();
        isJsHoldActive = false;

        try {
            Intent intent = new Intent(appCtx, CloudSyncForegroundService.class);
            intent.setAction(ACTION_RUN_NATIVE_SYNC);
            intent.putExtra(EXTRA_WIFI_ONLY, wifiOnly);
            intent.putExtra(EXTRA_SHOW_PROGRESS, showProgress);
            ContextCompat.startForegroundService(appCtx, intent);
        } catch (Exception e) {
            Log.w(TAG, "ForegroundService start fallback to JobScheduler", e);
            BackgroundCloudSyncService.scheduleImmediateSync(appCtx, wifiOnly);
        }
    }

    public static void handoffJsSyncToNative(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        boolean active = isJsHoldActive || prefs.getBoolean("js_sync_active", false);
        boolean pending = prefs.getBoolean("pending_upload", false) || prefs.getBoolean("force_sync_now", false);
        if ((!active && !pending) || isNativeSyncRunning.get()) {
            return;
        }

        boolean wifiOnly = false;
        boolean showProgress = true;
        try {
            JSONObject cfg = new JSONObject(prefs.getString("config_json", "{}"));
            wifiOnly = cfg.optBoolean("wifiOnlySync", false);
            showProgress = cfg.optBoolean("showSyncProgressNotification", true);
        } catch (Exception ignored) {}

        String pendingSnap = prefs.getString("pending_snapshot", "");
        String latestSnap = prefs.getString("latest_snapshot", "");
        SharedPreferences.Editor ed = prefs.edit()
            .putBoolean("js_sync_active", false)
            .putBoolean("pending_upload", true)
            .putBoolean("force_sync_now", true);
        if ((pendingSnap == null || pendingSnap.trim().isEmpty()) && latestSnap != null && !latestSnap.trim().isEmpty()) {
            ed.putString("pending_snapshot", latestSnap);
        }
        ed.apply();

        startNativeSync(appCtx, wifiOnly, showProgress);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        syncExecutor = Executors.newSingleThreadExecutor();
        isServiceCancelled = false;
        isServiceRunning = true;
    }

    private void startForegroundCompat(Notification notification) {
        if (notification == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    BackgroundNotificationPlugin.SYNC_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                );
            } else {
                startForeground(BackgroundNotificationPlugin.SYNC_NOTIFICATION_ID, notification);
            }
            isForegroundStarted = true;
        } catch (Exception e) {
            Log.e(TAG, "startForeground failed", e);
        }
    }

    private void stopForegroundCompat(boolean detachNotification) {
        if (!isForegroundStarted) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(detachNotification ? STOP_FOREGROUND_DETACH : STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(!detachNotification);
            }
        } catch (Exception ignored) {}
        isForegroundStarted = false;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        isServiceRunning = true;
        String action = intent != null ? intent.getAction() : null;

        SharedPreferences prefs = getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        int initProgress = intent != null ? intent.getIntExtra(EXTRA_PROGRESS, 12) : Math.max(12, prefs.getInt("js_sync_last_progress", 14));
        String initTitle = intent != null ? intent.getStringExtra(EXTRA_TITLE) : "⚡ أندرو • المزامنة السحابية في الخلفية";
        String initMessage = intent != null ? intent.getStringExtra(EXTRA_MESSAGE) : "جاري استكمال المزامنة السحابية تلقائياً...";
        if (initTitle == null || initTitle.isEmpty()) {
            initTitle = "⚡ أندرو • المزامنة السحابية في الخلفية";
        }
        if (initMessage == null) {
            initMessage = "جاري المزامنة السحابية الآمنة...";
        }

        boolean immediateOngoing = !ACTION_STOP_HOLD.equals(action);
        Notification immediateNotif = BackgroundNotificationPlugin.buildSyncProgressNotification(
            getApplicationContext(),
            initProgress,
            initTitle,
            initMessage,
            immediateOngoing,
            false,
            false
        );
        startForegroundCompat(immediateNotif);

        if (ACTION_STOP_HOLD.equals(action)) {
            isJsHoldActive = false;
            if (!isNativeSyncRunning.get()) {
                int finalPct = intent.getIntExtra(EXTRA_PROGRESS, 100);
                String finalTitle = intent.getStringExtra(EXTRA_TITLE);
                String finalMsg = intent.getStringExtra(EXTRA_MESSAGE);
                boolean isError = intent.getBooleanExtra(EXTRA_IS_ERROR, false);
                boolean isDeferred = intent.getBooleanExtra(EXTRA_IS_DEFERRED, false);

                stopForegroundCompat(true);
                BackgroundNotificationPlugin.showSyncProgressNotification(
                    getApplicationContext(),
                    finalPct,
                    finalTitle,
                    finalMsg,
                    false,
                    isError,
                    isDeferred
                );
                isServiceRunning = false;
                stopSelf(startId);
            }
            return START_NOT_STICKY;
        }

        if (ACTION_START_JS_HOLD.equals(action)) {
            isJsHoldActive = true;
            if (!isNativeSyncRunning.get()) {
                try {
                    NotificationManagerCompat.from(getApplicationContext())
                        .notify(BackgroundNotificationPlugin.SYNC_NOTIFICATION_ID, immediateNotif);
                } catch (SecurityException ignored) {}
            }
            return START_STICKY;
        }

        // ACTION_RUN_NATIVE_SYNC or null (restarted by Android after task/process kill)
        boolean wifiOnly = intent != null && intent.hasExtra(EXTRA_WIFI_ONLY)
            ? intent.getBooleanExtra(EXTRA_WIFI_ONLY, false)
            : readWifiOnlyFromConfig(prefs);
        boolean showProgress = intent != null && intent.hasExtra(EXTRA_SHOW_PROGRESS)
            ? intent.getBooleanExtra(EXTRA_SHOW_PROGRESS, true)
            : readShowProgressFromConfig(prefs);

        if (intent == null) {
            boolean shouldResume = prefs.getBoolean("js_sync_active", false)
                || prefs.getBoolean("pending_upload", false)
                || prefs.getBoolean("force_sync_now", false)
                || prefs.getBoolean("deferred_sync_due", false);
            if (!shouldResume) {
                stopForegroundCompat(false);
                isServiceRunning = false;
                stopSelf(startId);
                return START_NOT_STICKY;
            }
            prefs.edit()
                .putBoolean("js_sync_active", false)
                .putBoolean("pending_upload", true)
                .putBoolean("force_sync_now", true)
                .apply();
        }

        runNativeSyncAsync(wifiOnly, showProgress);
        return START_REDELIVER_INTENT;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        SharedPreferences prefs = getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        boolean wasJsActive = isJsHoldActive || prefs.getBoolean("js_sync_active", false);
        boolean hasWork = wasJsActive
            || prefs.getBoolean("pending_upload", false)
            || prefs.getBoolean("force_sync_now", false)
            || prefs.getBoolean("deferred_sync_due", false);

        if (hasWork && !isNativeSyncRunning.get()) {
            int lastPct = Math.max(16, Math.min(82, prefs.getInt("js_sync_last_progress", 20)));
            String pendingSnap = prefs.getString("pending_snapshot", "");
            String latestSnap = prefs.getString("latest_snapshot", "");

            SharedPreferences.Editor ed = prefs.edit()
                .putBoolean("js_sync_active", false)
                .putBoolean("pending_upload", true)
                .putBoolean("force_sync_now", true);
            if ((pendingSnap == null || pendingSnap.trim().isEmpty()) && latestSnap != null && !latestSnap.trim().isEmpty()) {
                ed.putString("pending_snapshot", latestSnap);
            }
            ed.apply();
            isJsHoldActive = false;

            boolean wifiOnly = readWifiOnlyFromConfig(prefs);
            boolean showProgress = readShowProgressFromConfig(prefs);

            if (showProgress) {
                Notification resumeNotif = BackgroundNotificationPlugin.buildSyncProgressNotification(
                    getApplicationContext(),
                    lastPct,
                    "⚡ أندرو • استكمال المزامنة بالخلفية",
                    "تم إغلاق التطبيق — جاري إكمال المزامنة السحابية بأمان...",
                    true,
                    false,
                    false
                );
                startForegroundCompat(resumeNotif);
                try {
                    NotificationManagerCompat.from(getApplicationContext())
                        .notify(BackgroundNotificationPlugin.SYNC_NOTIFICATION_ID, resumeNotif);
                } catch (SecurityException ignored) {}
            }

            runNativeSyncAsync(wifiOnly, showProgress);
        }
        super.onTaskRemoved(rootIntent);
    }

    private void runNativeSyncAsync(final boolean wifiOnly, final boolean showProgress) {
        if (!isNativeSyncRunning.compareAndSet(false, true)) {
            return;
        }
        isJsHoldActive = false;
        acquireWakeLock();

        if (syncExecutor == null || syncExecutor.isShutdown()) {
            syncExecutor = Executors.newSingleThreadExecutor();
        }

        syncExecutor.execute(() -> {
            final int[] finalPct = new int[] { 0 };
            final String[] finalTitle = new String[] { "" };
            final String[] finalMessage = new String[] { "" };
            final boolean[] finalIsError = new boolean[] { false };
            final boolean[] finalIsDeferred = new boolean[] { false };
            final boolean[] hasTerminalUpdate = new boolean[] { false };

            try {
                BackgroundCloudSyncService.ProgressCallback callback = (progress, title, message, ongoing, isError, isDeferred) -> {
                    if (!showProgress) return;
                    Notification n = BackgroundNotificationPlugin.buildSyncProgressNotification(
                        getApplicationContext(),
                        progress,
                        title,
                        message,
                        ongoing,
                        isError,
                        isDeferred
                    );
                    if (!ongoing) {
                        hasTerminalUpdate[0] = true;
                        finalPct[0] = progress;
                        finalTitle[0] = title != null ? title : "";
                        finalMessage[0] = message != null ? message : "";
                        finalIsError[0] = isError;
                        finalIsDeferred[0] = isDeferred;
                    }
                    try {
                        NotificationManagerCompat.from(getApplicationContext())
                            .notify(BackgroundNotificationPlugin.SYNC_NOTIFICATION_ID, n);
                    } catch (SecurityException ignored) {}
                };

                boolean needsReschedule = BackgroundCloudSyncService.executeSyncHeadless(
                    getApplicationContext(),
                    false,
                    callback,
                    () -> isServiceCancelled
                );
                if (needsReschedule) {
                    BackgroundCloudSyncService.scheduleImmediateSync(getApplicationContext(), wifiOnly, 15_000L);
                }
            } catch (Exception e) {
                Log.e(TAG, "Headless foreground sync failed", e);
                BackgroundCloudSyncService.scheduleImmediateSync(getApplicationContext(), wifiOnly, 15_000L);
            } finally {
                releaseWakeLock();
                isNativeSyncRunning.set(false);
                isServiceRunning = false;

                if (hasTerminalUpdate[0] && showProgress) {
                    stopForegroundCompat(true);
                    BackgroundNotificationPlugin.showSyncProgressNotification(
                        getApplicationContext(),
                        finalPct[0],
                        finalTitle[0],
                        finalMessage[0],
                        false,
                        finalIsError[0],
                        finalIsDeferred[0]
                    );
                } else {
                    stopForegroundCompat(!showProgress);
                }
                stopSelf();
            }
        });
    }

    private boolean readWifiOnlyFromConfig(SharedPreferences prefs) {
        try {
            JSONObject cfg = new JSONObject(prefs.getString("config_json", "{}"));
            return cfg.optBoolean("wifiOnlySync", false);
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean readShowProgressFromConfig(SharedPreferences prefs) {
        try {
            JSONObject cfg = new JSONObject(prefs.getString("config_json", "{}"));
            return cfg.optBoolean("showSyncProgressNotification", true);
        } catch (Exception ignored) {
            return true;
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) return;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Andrew:CloudSyncWakeLock");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(4L * 60L * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        isServiceCancelled = true;
        isServiceRunning = false;
        isJsHoldActive = false;
        releaseWakeLock();
        if (syncExecutor != null) {
            syncExecutor.shutdownNow();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
