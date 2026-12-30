package com.andrew.tailorapp;

import android.accounts.Account;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.atomic.AtomicBoolean;

public class BackgroundCloudSyncService extends JobService {
    private static final String TAG = "AndrewBgCloudSync";
    public static final String PREFS_NAME = "AndrewBgSyncPrefs";
    public static final int PERIODIC_JOB_ID = 8001;
    public static final int IMMEDIATE_JOB_ID = 8002;
    private static final int ALARM_REQ_CODE = 8099;
    private static final String BACKUP_FILENAME = "Andrew_System_Database.json";
    private static final String STRIPPED_PLACEHOLDER = "[STRIPPED_FOR_DATA_SAVER]";
    private static final AtomicBoolean syncInFlight = new AtomicBoolean(false);

    public interface ProgressCallback {
        void onProgress(int progress, String title, String message, boolean ongoing, boolean isError, boolean isDeferred);
    }

    public interface CancelCheck {
        boolean isCancelled();
    }

    private volatile boolean isCancelled = false;

    public static long getIntervalMsForFrequency(String syncFrequency) {
        if ("daily".equals(syncFrequency)) {
            return 24L * 60L * 60L * 1000L;
        }
        if ("hourly".equals(syncFrequency)) {
            return 60L * 60L * 1000L;
        }
        return 15L * 60L * 1000L;
    }

    public static boolean isScheduleIntervalDue(SharedPreferences prefs, String syncFrequency) {
        if (prefs == null || "manual".equals(syncFrequency)) return false;
        if (prefs.getBoolean("deferred_sync_due", false)) {
            return true;
        }
        if ("startup".equals(syncFrequency)) {
            return false;
        }
        if ("realtime".equals(syncFrequency) && prefs.getBoolean("pending_upload", false)) {
            return true;
        }
        long lastSync = prefs.getLong("last_native_sync_time", 0L);
        long intervalMs = getIntervalMsForFrequency(syncFrequency);
        return (System.currentTimeMillis() - lastSync) >= intervalMs;
    }

    public static void scheduleNextAlarm(Context context, String syncFrequency) {
        if (context == null) return;
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent intent = new Intent(context, CloudSyncAlarmReceiver.class);
        intent.setAction(CloudSyncAlarmReceiver.ACTION_CLOUD_SYNC_ALARM);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(context, ALARM_REQ_CODE, intent, flags);

        if ("manual".equals(syncFrequency) || "startup".equals(syncFrequency)) {
            am.cancel(pi);
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        long lastSync = prefs.getLong("last_native_sync_time", 0L);
        long now = System.currentTimeMillis();
        long intervalMs = getIntervalMsForFrequency(syncFrequency);
        long remaining = lastSync > 0L ? Math.max(60L * 1000L, (lastSync + intervalMs) - now) : intervalMs;
        long triggerAt = now + Math.min(intervalMs, remaining);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            }
            Log.d(TAG, "Armed closed-app AlarmManager sync (" + syncFrequency + ") in " + Math.max(1L, (triggerAt - now) / 60000L) + " min");
        } catch (Exception e) {
            try {
                am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } catch (Exception ignored) {}
        }
    }

    public static void cancelSyncAlarm(Context context) {
        if (context == null) return;
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent intent = new Intent(context, CloudSyncAlarmReceiver.class);
        intent.setAction(CloudSyncAlarmReceiver.ACTION_CLOUD_SYNC_ALARM);
        int flags = PendingIntent.FLAG_NO_CREATE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(context, ALARM_REQ_CODE, intent, flags);
        if (pi != null) {
            am.cancel(pi);
        }
    }

    public static boolean isPeriodicJobOnlyScheduled(Context context) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return false;
        for (JobInfo info : scheduler.getAllPendingJobs()) {
            if (info.getId() == PERIODIC_JOB_ID) {
                return true;
            }
        }
        return false;
    }

    public static void schedulePeriodicSync(Context context, String syncFrequency, boolean wifiOnlySync, boolean isConnected) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        if (!isConnected || "manual".equals(syncFrequency)) {
            scheduler.cancel(PERIODIC_JOB_ID);
            scheduler.cancel(IMMEDIATE_JOB_ID);
            cancelSyncAlarm(context);
            prefs.edit()
                    .remove("scheduled_freq")
                    .remove("scheduled_wifi")
                    .remove("scheduled_connected")
                    .apply();
            Log.d(TAG, "Cancelled background sync jobs and alarms (manual or disconnected)");
            return;
        }

        if ("startup".equals(syncFrequency)) {
            scheduler.cancel(PERIODIC_JOB_ID);
            cancelSyncAlarm(context);
            prefs.edit()
                    .putString("scheduled_freq", syncFrequency)
                    .putBoolean("scheduled_wifi", wifiOnlySync)
                    .putBoolean("scheduled_connected", true)
                    .apply();
            Log.d(TAG, "Cancelled periodic background jobs/alarms for startup-only sync mode");
            return;
        }

        String prevFreq = prefs.getString("scheduled_freq", "");
        boolean prevWifi = prefs.getBoolean("scheduled_wifi", false);
        boolean prevConn = prefs.getBoolean("scheduled_connected", false);
        if (prevConn && syncFrequency.equals(prevFreq) && prevWifi == wifiOnlySync && isPeriodicJobOnlyScheduled(context)) {
            Log.d(TAG, "Periodic background sync already armed with identical settings (" + syncFrequency + "); skipping redundant reschedule");
            return;
        }

        long intervalMs = getIntervalMsForFrequency(syncFrequency);
        int networkType = wifiOnlySync ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY;
        ComponentName componentName = new ComponentName(context, BackgroundCloudSyncService.class);
        JobInfo jobInfo = new JobInfo.Builder(PERIODIC_JOB_ID, componentName)
                .setRequiredNetworkType(networkType)
                .setPeriodic(intervalMs)
                .setPersisted(true)
                .build();

        int res = scheduler.schedule(jobInfo);
        prefs.edit()
                .putString("scheduled_freq", syncFrequency)
                .putBoolean("scheduled_wifi", wifiOnlySync)
                .putBoolean("scheduled_connected", true)
                .apply();
        scheduleNextAlarm(context, syncFrequency);
        Log.d(TAG, "Scheduled periodic sync + AlarmManager (" + syncFrequency + "), jobResult=" + res);
    }

    public static void scheduleImmediateSync(Context context, boolean wifiOnlySync) {
        scheduleImmediateSync(context, wifiOnlySync, 1500L);
    }

    public static void scheduleImmediateSync(Context context, boolean wifiOnlySync, long delayMs) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return;

        int networkType = wifiOnlySync ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY;
        long safeDelay = Math.max(1000L, Math.min(delayMs, 30L * 60L * 1000L));
        ComponentName componentName = new ComponentName(context, BackgroundCloudSyncService.class);
        JobInfo.Builder builder = new JobInfo.Builder(IMMEDIATE_JOB_ID, componentName)
                .setRequiredNetworkType(networkType)
                .setMinimumLatency(safeDelay)
                .setBackoffCriteria(30L * 1000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .setPersisted(true);

        scheduler.schedule(builder.build());
        Log.d(TAG, "Scheduled immediate background cloud sync in " + (safeDelay / 1000L) + "s");
    }

    public static boolean isPeriodicJobScheduled(Context context) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return false;
        for (JobInfo info : scheduler.getAllPendingJobs()) {
            if (info.getId() == PERIODIC_JOB_ID || info.getId() == IMMEDIATE_JOB_ID) {
                return true;
            }
        }
        return false;
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        isCancelled = false;
        final Context appCtx = getApplicationContext();
        final boolean isPeriodic = params != null && params.getJobId() == PERIODIC_JOB_ID;

        if (Build.VERSION.SDK_INT >= 34) {
            try {
                SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                JSONObject cfg = new JSONObject(prefs.getString("config_json", "{}"));
                boolean showProg = cfg.optBoolean("showSyncProgressNotification", true);
                boolean isConn = cfg.optBoolean("isConnected", false);
                String freq = cfg.optString("syncFrequency", "realtime");
                boolean hasWork = prefs.getBoolean("force_sync_now", false)
                        || prefs.getBoolean("deferred_sync_due", false)
                        || ("realtime".equals(freq) && prefs.getBoolean("pending_upload", false))
                        || (isPeriodic && isScheduleIntervalDue(prefs, freq));
                if (isConn && showProg && hasWork) {
                    Notification initNotif = BackgroundNotificationPlugin.buildSyncProgressNotification(
                            appCtx,
                            12,
                            "⚡ أندرو • المزامنة السحابية في الخلفية",
                            "جاري المزامنة السحابية الآمنة في الخلفية...",
                            true,
                            false,
                            false
                    );
                    setNotification(
                            params,
                            BackgroundNotificationPlugin.SYNC_NOTIFICATION_ID,
                            initNotif,
                            JobService.JOB_END_NOTIFICATION_POLICY_DETACH
                    );
                }
            } catch (Exception ignored) {}
        }

        Thread worker = new Thread(() -> {
            boolean needsReschedule = false;
            try {
                needsReschedule = executeSyncHeadless(appCtx, isPeriodic, null, () -> isCancelled);
            } catch (Exception e) {
                Log.e(TAG, "Background sync exception", e);
                needsReschedule = true;
            } finally {
                jobFinished(params, needsReschedule);
            }
        }, "AndrewBgCloudSyncWorker");
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        isCancelled = true;
        return true;
    }

    public static boolean executeSyncHeadless(
            Context context,
            boolean isPeriodicTrigger,
            ProgressCallback callback,
            CancelCheck cancelCheck
    ) {
        if (context == null) return false;
        Context appCtx = context.getApplicationContext();
        if (!syncInFlight.compareAndSet(false, true)) {
            Log.d(TAG, "Background sync already in flight; skipping duplicate execution.");
            return false;
        }
        try {
            BackgroundCloudSyncService runner = new BackgroundCloudSyncService();
            return runner.executeSyncTaskInternal(appCtx, isPeriodicTrigger, callback, cancelCheck);
        } finally {
            syncInFlight.set(false);
        }
    }

    private void notifyProgress(
            Context context,
            ProgressCallback callback,
            boolean enabled,
            int progress,
            String title,
            String message,
            boolean ongoing,
            boolean isError,
            boolean isDeferred
    ) {
        if (!enabled) return;
        try {
            if (callback != null) {
                callback.onProgress(progress, title, message, ongoing, isError, isDeferred);
            } else {
                BackgroundNotificationPlugin.showSyncProgressNotification(
                        context,
                        progress,
                        title,
                        message,
                        ongoing,
                        isError,
                        isDeferred
                );
            }
        } catch (Exception ignored) {}
    }

    private String getFallbackSkeletonJson() {
        return "{\"orders\":[],\"notes\":[],\"employees\":[],\"inventory\":[],\"expenses\":[],\"sales\":[],\"customers\":[],\"notifications\":[],\"heldOrders\":[],\"galleryItems\":[],\"version\":4,\"timestamp\":\"1970-01-01T00:00:00.000Z\"}";
    }

    private boolean isWorkCancelled(CancelCheck cancelCheck) {
        return isCancelled || (cancelCheck != null && cancelCheck.isCancelled());
    }

    private boolean handleSessionRefreshFailure(
            Context context,
            SharedPreferences prefs,
            ProgressCallback callback,
            boolean showProgress,
            boolean wifiOnly,
            boolean explicitlyRevoked,
            String revokedMsg
    ) {
        if (explicitlyRevoked) {
            prefs.edit()
                    .putBoolean("deferred_sync_due", true)
                    .putLong("deferred_sync_at", System.currentTimeMillis())
                    .putString("deferred_reason", "auth-revoked")
                    .putBoolean("force_sync_now", false)
                    .putInt("session_retry_count", 0)
                    .apply();
            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    0,
                    "⚠️ تعذرت المزامنة السحابية",
                    revokedMsg,
                    false,
                    true,
                    false
            );
            return false;
        }

        int retryCount = prefs.getInt("session_retry_count", 0) + 1;
        if (retryCount >= 3) {
            prefs.edit()
                    .putBoolean("deferred_sync_due", true)
                    .putLong("deferred_sync_at", System.currentTimeMillis())
                    .putString("deferred_reason", "auth-needs-app")
                    .putBoolean("force_sync_now", false)
                    .putInt("session_retry_count", retryCount)
                    .apply();
            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    0,
                    "⚠️ يلزم فتح التطبيق لتجديد الجلسة",
                    "عاد الإنترنت لكن تعذر تجديد جلسة Google Drive في الخلفية — افتح التطبيق لاستكمال المزامنة فوراً.",
                    false,
                    true,
                    false
            );
            return false;
        }

        long backoffMs = 25_000L * retryCount;
        prefs.edit()
                .putBoolean("deferred_sync_due", true)
                .putLong("deferred_sync_at", System.currentTimeMillis())
                .putString("deferred_reason", "session-retry")
                .putBoolean("force_sync_now", true)
                .putInt("session_retry_count", retryCount)
                .apply();
        notifyProgress(
                context,
                callback,
                showProgress,
                15,
                "⏳ أندرو • جاري تجديد جلسة السحابة",
                "عاد الإنترنت — إعادة محاولة تجديد الجلسة تلقائياً خلال ثوانٍ (" + retryCount + "/3)...",
                false,
                false,
                true
        );
        scheduleImmediateSync(context, wifiOnly, backoffMs);
        // Return false so JobScheduler does not add a duplicate tight retry loop on top of scheduleImmediateSync
        return false;
    }

    private boolean executeSyncTaskInternal(
            Context context,
            boolean isPeriodicTrigger,
            ProgressCallback callback,
            CancelCheck cancelCheck
    ) {
        if (isWorkCancelled(cancelCheck)) return true;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean hasPending = prefs.getBoolean("pending_upload", false);
        boolean deferredDue = prefs.getBoolean("deferred_sync_due", false);
        boolean forceSyncNow = prefs.getBoolean("force_sync_now", false);
        String pendingSnapshot = prefs.getString("pending_snapshot", null);
        String latestSnapshot = prefs.getString("latest_snapshot", null);
        String snapshotStr = (pendingSnapshot != null && !pendingSnapshot.trim().isEmpty())
                ? pendingSnapshot
                : latestSnapshot;
        if (snapshotStr == null || snapshotStr.trim().isEmpty()) {
            snapshotStr = getFallbackSkeletonJson();
        }
        String credsStr = prefs.getString("credentials_json", null);
        String configStr = prefs.getString("config_json", "{}");

        if (credsStr == null) {
            return false;
        }

        boolean showProgress = true;
        boolean wifiOnly = false;
        String freq = "realtime";
        try {
            JSONObject config = new JSONObject(configStr);
            showProgress = config.optBoolean("showSyncProgressNotification", true);
            wifiOnly = config.optBoolean("wifiOnlySync", false);
            freq = config.optString("syncFrequency", "realtime");

            if (!config.optBoolean("isConnected", false)) {
                return false;
            }
            if (!forceSyncNow && "manual".equals(freq)) {
                return false;
            }
            boolean intervalDue = isScheduleIntervalDue(prefs, freq);
            boolean realtimePending = "realtime".equals(freq) && hasPending;
            if (!forceSyncNow && !deferredDue && !realtimePending) {
                if ("startup".equals(freq) || !intervalDue) {
                    return false;
                }
            }

            if (!isNetworkAvailable(context)) {
                prefs.edit()
                        .putBoolean("deferred_sync_due", true)
                        .putLong("deferred_sync_at", System.currentTimeMillis())
                        .putString("deferred_reason", "offline")
                        .putBoolean("force_sync_now", true)
                        .apply();
                notifyProgress(
                        context,
                        callback,
                        showProgress,
                        0,
                        "⏳ أندرو • المزامنة السحابية مؤجلة",
                        "لا يوجد اتصال بالإنترنت — ستبدأ المزامنة تلقائياً فور عودة الشبكة.",
                        false,
                        false,
                        true
                );
                scheduleImmediateSync(context, wifiOnly);
                return true;
            }

            if (wifiOnly && !isUnmeteredWifiAvailable(context)) {
                prefs.edit()
                        .putBoolean("deferred_sync_due", true)
                        .putLong("deferred_sync_at", System.currentTimeMillis())
                        .putString("deferred_reason", "waiting-wifi")
                        .putBoolean("force_sync_now", true)
                        .apply();
                notifyProgress(
                        context,
                        callback,
                        showProgress,
                        0,
                        "⏳ أندرو • المزامنة السحابية مؤجلة",
                        "بانتظار شبكة الواي فاي — ستبدأ المزامنة تلقائياً فور الاتصال بواي فاي.",
                        false,
                        false,
                        true
                );
                scheduleImmediateSync(context, true);
                return true;
            }

            prefs.edit()
                    .putBoolean("force_sync_now", false)
                    .putString("deferred_reason", "")
                    .apply();

            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    12,
                    "⚡ أندرو • المزامنة السحابية في الخلفية",
                    "تهيئة الاتصال وتجهيز البيانات للمطابقة الذكية...",
                    true,
                    false,
                    false
            );

            JSONObject creds = new JSONObject(credsStr);
            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    26,
                    "⚡ أندرو • المزامنة السحابية في الخلفية",
                    "التحقق من الجلسة السحابية الدائمة لـ Google Drive...",
                    true,
                    false,
                    false
            );

            TokenRefreshResult initialTokenRes = ensureValidTokenWithStatus(context, creds, prefs, false);
            String token = initialTokenRes.token;
            if (token == null || token.isEmpty()) {
                return handleSessionRefreshFailure(
                        context,
                        prefs,
                        callback,
                        showProgress,
                        wifiOnly,
                        initialTokenRes.explicitlyRevoked,
                        "يرجى إعادة تفويض حساب Google Drive من إعدادات السحابة."
                );
            }

            if (isWorkCancelled(cancelCheck)) return true;

            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    44,
                    "⚡ أندرو • المزامنة السحابية في الخلفية",
                    "جاري البحث عن النسخة السحابية وفحص التحديثات...",
                    true,
                    false,
                    false
            );

            String existingFileId = null;
            try {
                existingFileId = findExistingBackupFileId(token, cancelCheck);
            } catch (UnauthorizedException ue) {
                TokenRefreshResult retryRes = ensureValidTokenWithStatus(context, creds, prefs, true);
                token = retryRes.token;
                if (token == null || token.isEmpty()) {
                    return handleSessionRefreshFailure(
                            context,
                            prefs,
                            callback,
                            showProgress,
                            wifiOnly,
                            retryRes.explicitlyRevoked,
                            "يرجى إعادة تفويض حساب Google Drive من إعدادات السحابة."
                    );
                }
                existingFileId = findExistingBackupFileId(token, cancelCheck);
            }

            JSONObject cloudData = null;
            if (existingFileId != null) {
                notifyProgress(
                        context,
                        callback,
                        showProgress,
                        56,
                        "⚡ أندرو • المزامنة السحابية في الخلفية",
                        "جاري تنزيل أحدث نسخة سحابية ودمج تعديلات الإصدارات...",
                        true,
                        false,
                        false
                );
                cloudData = downloadDriveFile(token, existingFileId, cancelCheck);
            }

            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    70,
                    "⚡ أندرو • المزامنة السحابية في الخلفية",
                    "جاري الدمج الثنائي الآمن دون حذف أي بيانات...",
                    true,
                    false,
                    false
            );

            JSONObject localSnapshot = new JSONObject(snapshotStr);
            JSONObject mergedPayload = mergeSnapshotWithCloud(localSnapshot, cloudData);
            String mergedJson = mergedPayload.toString();

            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    82,
                    "⚡ أندرو • المزامنة السحابية في الخلفية",
                    "جاري الرفع الآمن للنسخة المدمجة...",
                    true,
                    false,
                    false
            );

            int uploadStatus = uploadDriveFileResilient(context, callback, cancelCheck, token, existingFileId, mergedJson, showProgress);
            if (uploadStatus == 401) {
                TokenRefreshResult retryRes = ensureValidTokenWithStatus(context, creds, prefs, true);
                String refreshed = retryRes.token;
                if (refreshed == null || refreshed.isEmpty()) {
                    return handleSessionRefreshFailure(
                            context,
                            prefs,
                            callback,
                            showProgress,
                            wifiOnly,
                            retryRes.explicitlyRevoked,
                            "تعذر تجديد تصريح Google Drive، يرجى فتح التطبيق."
                    );
                }
                uploadStatus = uploadDriveFileResilient(context, callback, cancelCheck, refreshed, existingFileId, mergedJson, showProgress);
            }

            if (uploadStatus >= 200 && uploadStatus < 300) {
                long now = System.currentTimeMillis();
                prefs.edit()
                        .putBoolean("pending_upload", false)
                        .putBoolean("deferred_sync_due", false)
                        .putLong("deferred_sync_at", 0L)
                        .putString("deferred_reason", "")
                        .putInt("session_retry_count", 0)
                        .putBoolean("force_sync_now", false)
                        .putBoolean("js_sync_active", false)
                        .remove("pending_snapshot")
                        .putString("latest_snapshot", mergedJson)
                        .putString("synced_cloud_snapshot", mergedJson)
                        .putLong("synced_cloud_snapshot_ts", now)
                        .putLong("last_native_sync_time", now)
                        .apply();
                scheduleNextAlarm(context, freq);
                Log.d(TAG, "Headless Android background cloud sync succeeded!");
                notifyProgress(
                        context,
                        callback,
                        showProgress,
                        100,
                        "✅ أندرو • اكتملت المزامنة السحابية بنجاح",
                        "تم دمج وحفظ جميع التعديلات والإصدارات بأمان على Google Drive.",
                        false,
                        false,
                        false
                );
                return false;
            }

            if (!isNetworkAvailable(context)) {
                prefs.edit().putBoolean("deferred_sync_due", true).apply();
                notifyProgress(
                        context,
                        callback,
                        showProgress,
                        0,
                        "⏳ أندرو • المزامنة السحابية مؤجلة",
                        "انقطع الاتصال أثناء الرفع — تم تأجيل الجدولة حتى عودة الإنترنت.",
                        false,
                        false,
                        true
                );
                return true;
            }

            prefs.edit().putBoolean("deferred_sync_due", true).apply();
            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    0,
                    "⏳ أندرو • المزامنة السحابية مؤجلة",
                    "تعذر إتمام الرفع الآن — ستتم إعادة المحاولة تلقائياً.",
                    false,
                    false,
                    true
            );
            return true;
        } catch (java.net.UnknownHostException | java.net.ConnectException | java.net.SocketTimeoutException | java.net.NoRouteToHostException netErr) {
            Log.d(TAG, "Weak/offline network in background sync; deferring until internet returns");
            prefs.edit()
                    .putBoolean("deferred_sync_due", true)
                    .putLong("deferred_sync_at", System.currentTimeMillis())
                    .putBoolean("force_sync_now", true)
                    .apply();
            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    0,
                    "⏳ أندرو • المزامنة السحابية مؤجلة",
                    "الاتصال بالإنترنت غير متاح أو ضعيف — سيتم استكمال المزامنة تلقائياً فور تحسن الشبكة.",
                    false,
                    false,
                    true
            );
            scheduleImmediateSync(context, wifiOnly);
            return true;
        } catch (Exception e) {
            Log.e(TAG, "Sync failed in background job", e);
            prefs.edit().putBoolean("deferred_sync_due", true).apply();
            notifyProgress(
                    context,
                    callback,
                    showProgress,
                    0,
                    "⚠️ أندرو • تم تأجيل المزامنة",
                    "حدث انقطاع مؤقت — سيتم استئناف المزامنة تلقائياً.",
                    false,
                    false,
                    true
            );
            return true;
        }
    }

    public static boolean isNetworkAvailable(Context context) {
        try {
            android.net.ConnectivityManager cm =
                    (android.net.ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                android.net.Network active = cm.getActiveNetwork();
                if (active == null) return false;
                android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                return caps != null && caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET);
            } else {
                android.net.NetworkInfo info = cm.getActiveNetworkInfo();
                return info != null && info.isConnected();
            }
        } catch (Exception ignored) {
            return true;
        }
    }

    public static boolean isUnmeteredWifiAvailable(Context context) {
        try {
            android.net.ConnectivityManager cm =
                    (android.net.ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                android.net.Network active = cm.getActiveNetwork();
                if (active == null) return false;
                android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                if (caps == null || !caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                    return false;
                }
                return caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)
                        || caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)
                        || caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
            } else {
                android.net.NetworkInfo info = cm.getActiveNetworkInfo();
                return info != null && info.isConnected() && info.getType() == android.net.ConnectivityManager.TYPE_WIFI;
            }
        } catch (Exception ignored) {
            return true;
        }
    }

    private static class UnauthorizedException extends Exception {
        UnauthorizedException() { super("HTTP 401 Unauthorized"); }
    }

    private static class TokenRefreshResult {
        final String token;
        final boolean explicitlyRevoked;

        TokenRefreshResult(String token, boolean explicitlyRevoked) {
            this.token = token;
            this.explicitlyRevoked = explicitlyRevoked;
        }
    }

    private static class HttpPostResult {
        final int code;
        final String body;

        HttpPostResult(int code, String body) {
            this.code = code;
            this.body = body != null ? body : "";
        }
    }

    private static boolean isExplicitRevokeError(int code, String body) {
        if (code != 400 || body == null || body.isEmpty()) return false;
        return body.contains("invalid_grant")
                || body.contains("Token has been expired or revoked")
                || body.contains("token has been revoked");
    }

    private TokenRefreshResult tryNativeGooglePlayToken(Context context, String oldToken, boolean forceRefresh, String savedEmail) {
        if (context == null) return new TokenRefreshResult(null, false);
        try {
            Class<?> signInClass = Class.forName("com.google.android.gms.auth.api.signin.GoogleSignIn");
            Method getLast = signInClass.getMethod("getLastSignedInAccount", Context.class);
            Object accountObj = getLast.invoke(null, context);
            if (accountObj == null) {
                String serverClientId = "";
                try {
                    int resId = context.getResources().getIdentifier("server_client_id", "string", context.getPackageName());
                    if (resId != 0) {
                        String val = context.getString(resId);
                        if (val != null) serverClientId = val.trim();
                    }
                } catch (Throwable ignored) {}

                int[] tiers = serverClientId.isEmpty()
                    ? new int[] { 1, 2, 3 }
                    : new int[] { 0, 1, 2, 3 };
                for (int tier : tiers) {
                    if (accountObj != null) break;
                    try {
                        Class<?> gsoClass = Class.forName("com.google.android.gms.auth.api.signin.GoogleSignInOptions");
                        Object defaultSignIn = gsoClass.getField("DEFAULT_SIGN_IN").get(null);
                        Class<?> gsoBuilderClass = Class.forName("com.google.android.gms.auth.api.signin.GoogleSignInOptions$Builder");
                        Object builder = gsoBuilderClass.getConstructor(gsoClass).newInstance(defaultSignIn);
                        builder.getClass().getMethod("requestEmail").invoke(builder);

                        if (tier == 0 && !serverClientId.isEmpty()) {
                            builder.getClass().getMethod("requestIdToken", String.class).invoke(builder, serverClientId);
                        }
                        if (tier == 0 || tier == 1) {
                            Class<?> scopeClass = Class.forName("com.google.android.gms.common.api.Scope");
                            Object driveScope = scopeClass.getConstructor(String.class)
                                .newInstance("https://www.googleapis.com/auth/drive.file");
                            Object gmailScope = scopeClass.getConstructor(String.class)
                                .newInstance("https://www.googleapis.com/auth/gmail.send");
                            Object extraScopes = java.lang.reflect.Array.newInstance(scopeClass, 1);
                            java.lang.reflect.Array.set(extraScopes, 0, gmailScope);
                            builder.getClass()
                                .getMethod("requestScopes", scopeClass, extraScopes.getClass())
                                .invoke(builder, driveScope, extraScopes);
                        } else if (tier == 2) {
                            Class<?> scopeClass = Class.forName("com.google.android.gms.common.api.Scope");
                            Object driveScope = scopeClass.getConstructor(String.class)
                                .newInstance("https://www.googleapis.com/auth/drive.file");
                            Object emptyScopes = java.lang.reflect.Array.newInstance(scopeClass, 0);
                            builder.getClass()
                                .getMethod("requestScopes", scopeClass, emptyScopes.getClass())
                                .invoke(builder, driveScope, emptyScopes);
                        }

                        Object gso = builder.getClass().getMethod("build").invoke(builder);
                        Method getClient = signInClass.getMethod("getClient", Context.class, gsoClass);
                        Object signInClient = getClient.invoke(null, context, gso);
                        Object task = signInClient.getClass().getMethod("silentSignIn").invoke(signInClient);

                        Class<?> tasksClass = Class.forName("com.google.android.gms.tasks.Tasks");
                        Class<?> taskBaseClass = Class.forName("com.google.android.gms.tasks.Task");
                        Method awaitMethod = tasksClass.getMethod("await", taskBaseClass, long.class, java.util.concurrent.TimeUnit.class);
                        accountObj = awaitMethod.invoke(null, task, 8L, java.util.concurrent.TimeUnit.SECONDS);
                    } catch (Throwable silentErr) {
                        Log.d(TAG, "silentSignIn tier " + tier + " unavailable: " + silentErr.getMessage());
                    }
                }
            }
            Account account = null;
            if (accountObj != null) {
                Method getAccount = accountObj.getClass().getMethod("getAccount");
                Object androidAccountObj = getAccount.invoke(accountObj);
                if (androidAccountObj instanceof Account) {
                    account = (Account) androidAccountObj;
                }
            }
            if (account == null && savedEmail != null && !savedEmail.trim().isEmpty() && savedEmail.contains("@")) {
                account = new Account(savedEmail.trim(), "com.google");
            }
            if (account == null) {
                return new TokenRefreshResult(null, false);
            }

            Class<?> authUtilClass = Class.forName("com.google.android.gms.auth.GoogleAuthUtil");
            if (forceRefresh && oldToken != null && !oldToken.isEmpty()) {
                try {
                    Method clearToken = authUtilClass.getMethod("clearToken", Context.class, String.class);
                    clearToken.invoke(null, context, oldToken);
                } catch (Exception ignored) {}
            }

            Method getToken = authUtilClass.getMethod("getToken", Context.class, Account.class, String.class);
            String[] scopesToTry = new String[] {
                "oauth2:https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile",
                "oauth2:https://www.googleapis.com/auth/drive.file"
            };
            boolean sawRecoverable = false;
            for (String scope : scopesToTry) {
                try {
                    Object freshToken = getToken.invoke(null, context, account, scope);
                    if (freshToken instanceof String && !((String) freshToken).isEmpty()) {
                        return new TokenRefreshResult((String) freshToken, false);
                    }
                } catch (InvocationTargetException ite) {
                    Throwable cause = ite.getCause();
                    if (cause != null) {
                        String causeName = cause.getClass().getSimpleName();
                        Log.w(TAG, "Native GoogleAuthUtil token refresh failed (" + scope + "): " + causeName + " - " + cause.getMessage());
                        if (causeName.contains("UserRecoverableAuthException")) {
                            sawRecoverable = true;
                        }
                    }
                } catch (Throwable inner) {
                    Log.d(TAG, "Native GoogleAuthUtil scope error: " + inner.getMessage());
                }
            }
            if (sawRecoverable) {
                return new TokenRefreshResult(null, true);
            }
        } catch (Throwable t) {
            Log.d(TAG, "Native GoogleAuthUtil reflection unavailable: " + t.getMessage());
        }
        return new TokenRefreshResult(null, false);
    }

    private TokenRefreshResult ensureValidTokenWithStatus(
            Context context,
            JSONObject creds,
            SharedPreferences prefs,
            boolean forceRefresh
    ) {
        String accessToken = creds.optString("accessToken", "");
        long expiresAt = creds.optLong("expiresAt", 0L);
        String refreshToken = creds.optString("refreshToken", "");

        if (!forceRefresh && !accessToken.isEmpty() && expiresAt > System.currentTimeMillis() + 60000L) {
            return new TokenRefreshResult(accessToken, false);
        }

        boolean explicitlyRevoked = false;
        String freshJson = null;

        if (!refreshToken.isEmpty()) {
            String clientId = creds.optString("clientId", "");
            String clientSecret = creds.optString("clientSecret", "");
            String singleProxyUrl = creds.optString("proxyUrl", "");
            JSONArray proxyUrls = creds.optJSONArray("proxyUrls");

            java.util.List<String> urlsToTry = new java.util.ArrayList<>();
            if (proxyUrls != null) {
                for (int i = 0; i < proxyUrls.length(); i++) {
                    String u = proxyUrls.optString(i, "");
                    if (!u.isEmpty() && u.startsWith("http") && !urlsToTry.contains(u)) {
                        urlsToTry.add(u);
                    }
                }
            }
            if (!singleProxyUrl.isEmpty() && singleProxyUrl.startsWith("http") && !urlsToTry.contains(singleProxyUrl)) {
                urlsToTry.add(singleProxyUrl);
            }

            for (String proxyUrl : urlsToTry) {
                try {
                    JSONObject reqBody = new JSONObject();
                    reqBody.put("refresh_token", refreshToken);
                    reqBody.put("client_id", clientId);
                    reqBody.put("client_secret", clientSecret);
                    reqBody.put("grant_type", "refresh_token");
                    String target = proxyUrl.replaceAll("/$", "") + "/api/oauth/exchange";
                    HttpPostResult res = postJsonWithStatus(target, reqBody.toString());
                    if (res.code >= 200 && res.code < 300 && !res.body.isEmpty()) {
                        freshJson = res.body;
                        explicitlyRevoked = false;
                        break;
                    }
                    if (isExplicitRevokeError(res.code, res.body)) {
                        Log.w(TAG, "Proxy reported invalid_grant; will verify directly with Google before revoking");
                    }
                } catch (Exception e) {
                    Log.d(TAG, "Proxy refresh transient error: " + e.getMessage());
                }
            }

            if (freshJson == null) {
                try {
                    StringBuilder form = new StringBuilder();
                    form.append("client_id=").append(URLEncoder.encode(clientId, "UTF-8"));
                    if (!clientSecret.isEmpty()) {
                        form.append("&client_secret=").append(URLEncoder.encode(clientSecret, "UTF-8"));
                    }
                    form.append("&refresh_token=").append(URLEncoder.encode(refreshToken, "UTF-8"));
                    form.append("&grant_type=refresh_token");
                    HttpPostResult res = postFormWithStatus("https://oauth2.googleapis.com/token", form.toString());
                    if (res.code >= 200 && res.code < 300 && !res.body.isEmpty()) {
                        freshJson = res.body;
                        explicitlyRevoked = false;
                    } else if (isNetworkAvailable(context) && isExplicitRevokeError(res.code, res.body)) {
                        explicitlyRevoked = true;
                        Log.w(TAG, "Direct Google token endpoint confirmed invalid_grant");
                    }
                } catch (Exception e) {
                    Log.d(TAG, "Direct Google token refresh transient error: " + e.getMessage());
                }
            }

            if (freshJson != null) {
                try {
                    JSONObject tokenObj = new JSONObject(freshJson);
                    String newAccess = tokenObj.optString("access_token", "");
                    String rotatedRefresh = tokenObj.optString("refresh_token", "");
                    long expiresIn = tokenObj.optLong("expires_in", 3599L);
                    if (!newAccess.isEmpty()) {
                        creds.put("accessToken", newAccess);
                        if (!rotatedRefresh.isEmpty()) {
                            creds.put("refreshToken", rotatedRefresh);
                        }
                        creds.put("permanentlyConnected", true);
                        creds.put("expiresAt", System.currentTimeMillis() + Math.max(60L, expiresIn - 480L) * 1000L);
                        prefs.edit().putString("credentials_json", creds.toString()).apply();
                        return new TokenRefreshResult(newAccess, false);
                    }
                } catch (Exception ignored) {}
            }
        }

        // Try Android Google Play Services silently (with one brief settle retry if network just reconnected)
        String savedEmail = creds.optString("email", "").trim();
        for (int playAttempt = 0; playAttempt < 2; playAttempt++) {
            TokenRefreshResult playRes = tryNativeGooglePlayToken(context, accessToken, forceRefresh || playAttempt > 0, savedEmail);
            if (playRes.token != null && !playRes.token.isEmpty()) {
                try {
                    String latestRaw = prefs.getString("credentials_json", null);
                    JSONObject latestCreds = (latestRaw != null && !latestRaw.trim().isEmpty())
                        ? new JSONObject(latestRaw)
                        : creds;
                    String latestRefresh = latestCreds.optString("refreshToken", "");
                    latestCreds.put("accessToken", playRes.token);
                    latestCreds.put("permanentlyConnected", true);
                    if (explicitlyRevoked && !refreshToken.isEmpty() && refreshToken.equals(latestRefresh)) {
                        latestCreds.remove("refreshToken");
                    }
                    latestCreds.put("expiresAt", System.currentTimeMillis() + 50L * 60L * 1000L);
                    prefs.edit()
                            .putString("credentials_json", latestCreds.toString())
                            .putInt("session_retry_count", 0)
                            .apply();
                } catch (Exception ignored) {}
                return new TokenRefreshResult(playRes.token, false);
            }
            if (playRes.explicitlyRevoked) {
                explicitlyRevoked = true;
                break;
            }
            if (playAttempt == 0 && isNetworkAvailable(context)) {
                try {
                    Thread.sleep(2500L);
                } catch (InterruptedException ignored) {
                    break;
                }
            }
        }

        boolean tokenStillFresh = expiresAt > System.currentTimeMillis() + 30000L;
        if (!explicitlyRevoked && !forceRefresh && !accessToken.isEmpty() && tokenStillFresh) {
            return new TokenRefreshResult(accessToken, false);
        }
        return new TokenRefreshResult(null, explicitlyRevoked);
    }

    private String findExistingBackupFileId(String token, CancelCheck cancelCheck) throws Exception {
        String q = URLEncoder.encode("name = '" + BACKUP_FILENAME + "' and trashed = false", "UTF-8");
        String urlStr = "https://www.googleapis.com/drive/v3/files?q=" + q + "&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc";
        Exception lastEx = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            if (isWorkCancelled(cancelCheck)) return null;
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(25000);
                conn.setReadTimeout(35000);
                conn.setRequestProperty("Authorization", "Bearer " + token);

                int code = conn.getResponseCode();
                if (code == 401) {
                    throw new UnauthorizedException();
                }
                if (code >= 200 && code < 300) {
                    String resp = readStream(conn.getInputStream());
                    JSONObject obj = new JSONObject(resp);
                    JSONArray files = obj.optJSONArray("files");
                    if (files != null && files.length() > 0) {
                        return files.getJSONObject(0).optString("id", null);
                    }
                    return null;
                }
                if (code < 500 && code != 429 && code != 408) {
                    return null;
                }
            } catch (UnauthorizedException ue) {
                throw ue;
            } catch (Exception e) {
                lastEx = e;
            } finally {
                if (conn != null) conn.disconnect();
            }
            Thread.sleep(1200L * (attempt + 1));
        }
        if (lastEx != null) throw lastEx;
        return null;
    }

    private JSONObject downloadDriveFile(String token, String fileId, CancelCheck cancelCheck) throws UnauthorizedException {
        for (int attempt = 0; attempt < 3; attempt++) {
            if (isWorkCancelled(cancelCheck)) return null;
            HttpURLConnection conn = null;
            try {
                String urlStr = "https://www.googleapis.com/drive/v3/files/" + fileId + "?alt=media";
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(25000);
                conn.setReadTimeout(60000);
                conn.setRequestProperty("Authorization", "Bearer " + token);
                int code = conn.getResponseCode();
                if (code == 401) throw new UnauthorizedException();
                if (code >= 200 && code < 300) {
                    return new JSONObject(readStream(conn.getInputStream()));
                }
            } catch (UnauthorizedException ue) {
                throw ue;
            } catch (Exception e) {
                Log.w(TAG, "Download attempt " + (attempt + 1) + " failed", e);
                try {
                    Thread.sleep(1500L * (attempt + 1));
                } catch (InterruptedException ignored) {}
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }

    private long parseSafeTimestamp(Object val) {
        if (val == null || val == JSONObject.NULL) return 0L;
        if (val instanceof Number) {
            long n = ((Number) val).longValue();
            return n > 1000L ? n : 0L;
        }
        String str = String.valueOf(val).trim();
        if (str.isEmpty() || "null".equalsIgnoreCase(str)) return 0L;
        if (str.matches("^\\d+$")) {
            try {
                long n = Long.parseLong(str);
                return n > 1000L ? n : 0L;
            } catch (Exception ignored) {}
        }
        String[] patterns = new String[] {
            "yyyy-MM-dd'T'HH:mm:ss.SSSX",
            "yyyy-MM-dd'T'HH:mm:ssX",
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd HH:mm:ss",
            "yyyy-MM-dd"
        };
        for (String p : patterns) {
            try {
                SimpleDateFormat sdf = new SimpleDateFormat(p, Locale.US);
                if (p.contains("'Z'") || p.endsWith("X")) {
                    sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                }
                Date d = sdf.parse(str);
                if (d != null && d.getTime() > 1000L) {
                    return d.getTime();
                }
            } catch (Exception ignored) {}
        }
        return 0L;
    }

    private long getRecordEffectiveTime(JSONObject item) {
        if (item == null) return 0L;
        String[] keys = new String[] {
            "lastModified", "updatedAt", "modifiedAt", "lastUpdated",
            "soldDate", "completedAt", "deliveredAt", "date",
            "receivedDate", "createdAt", "timestamp", "joinDate"
        };
        long best = 0L;
        for (String k : keys) {
            long t = parseSafeTimestamp(item.opt(k));
            if (t > best) best = t;
        }
        String[] nested = new String[] { "history", "transactions", "payrollHistory", "movements", "auditLog", "instances" };
        for (String arrKey : nested) {
            JSONArray arr = item.optJSONArray(arrKey);
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject entry = arr.optJSONObject(i);
                    if (entry != null) {
                        for (String ek : new String[] { "lastModified", "date", "timestamp", "createdAt", "soldDate" }) {
                            long et = parseSafeTimestamp(entry.opt(ek));
                            if (et > best) best = et;
                        }
                    }
                }
            }
        }
        return best;
    }

    private JSONArray mergeNestedArrays(JSONArray a, JSONArray b) {
        if ((a == null || a.length() == 0) && (b == null || b.length() == 0)) return null;
        Map<String, JSONObject> map = new LinkedHashMap<>();
        JSONArray[] lists = new JSONArray[] { b, a };
        for (JSONArray list : lists) {
            if (list == null) continue;
            for (int i = 0; i < list.length(); i++) {
                JSONObject obj = list.optJSONObject(i);
                if (obj == null) continue;
                String key = obj.has("id")
                    ? String.valueOf(obj.opt("id"))
                    : (obj.optString("date", "") + "_" + obj.optString("amount", obj.optString("quantity", "")) + "_" + obj.optString("type", obj.optString("action", "")));
                map.put(key, obj);
            }
        }
        JSONArray out = new JSONArray();
        for (JSONObject v : map.values()) out.put(v);
        return out;
    }

    private JSONObject mergeRecordDetails(JSONObject primary, JSONObject secondary) {
        if (secondary == null) return primary;
        if (primary == null) return secondary;
        try {
            JSONObject out = new JSONObject(secondary.toString());
            Iterator<String> keys = primary.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                Object val = primary.opt(k);
                out.put(k, val);
            }
            for (String mediaKey : new String[] { "imageUrl", "thumbnailUrl", "originalUrl" }) {
                if (STRIPPED_PLACEHOLDER.equals(out.optString(mediaKey)) && secondary.has(mediaKey)) {
                    String secVal = secondary.optString(mediaKey, "");
                    if (!secVal.isEmpty() && !STRIPPED_PLACEHOLDER.equals(secVal)) {
                        out.put(mediaKey, secVal);
                    }
                }
            }
            for (String nestedKey : new String[] { "history", "transactions", "payrollHistory", "movements" }) {
                JSONArray mergedNested = mergeNestedArrays(primary.optJSONArray(nestedKey), secondary.optJSONArray(nestedKey));
                if (mergedNested != null) {
                    out.put(nestedKey, mergedNested);
                }
            }
            JSONArray absA = primary.optJSONArray("absenceDates");
            JSONArray absB = secondary.optJSONArray("absenceDates");
            if (absA != null || absB != null) {
                Set<String> set = new LinkedHashSet<>();
                if (absB != null) for (int i = 0; i < absB.length(); i++) set.add(absB.optString(i));
                if (absA != null) for (int i = 0; i < absA.length(); i++) set.add(absA.optString(i));
                JSONArray absOut = new JSONArray();
                for (String s : set) absOut.put(s);
                out.put("absenceDates", absOut);
            }
            return out;
        } catch (Exception e) {
            return primary;
        }
    }

    private JSONArray filterClearedSafe(JSONArray arr, String clearIso, long backupTime) {
        if (arr == null || clearIso == null || clearIso.isEmpty()) return arr;
        long clearTime = parseSafeTimestamp(clearIso);
        if (clearTime <= 0L) return arr;
        JSONArray out = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject item = arr.optJSONObject(i);
            if (item == null) continue;
            long t = getRecordEffectiveTime(item);
            if (backupTime > clearTime) {
                if (t == 0L || t > clearTime) {
                    out.put(item);
                }
            } else if (t > clearTime) {
                out.put(item);
            }
        }
        return out;
    }

    private JSONObject mergeSnapshotWithCloud(JSONObject localSnapshot, JSONObject cloudData) throws Exception {
        String[] collections = new String[] {
                "orders", "notes", "employees", "inventory", "expenses",
                "sales", "customers", "notifications", "heldOrders", "galleryItems"
        };
        long cloudBackupTime = cloudData != null ? parseSafeTimestamp(cloudData.opt("timestamp")) : 0L;
        long localBackupTime = parseSafeTimestamp(localSnapshot.opt("timestamp"));

        JSONObject localSettings = localSnapshot.optJSONObject("settings");
        JSONObject cloudSettings = cloudData != null ? cloudData.optJSONObject("settings") : null;
        JSONObject lClears = localSettings != null ? localSettings.optJSONObject("collectionsClears") : null;
        JSONObject cClears = cloudSettings != null ? cloudSettings.optJSONObject("collectionsClears") : null;
        JSONObject mergedClears = cClears != null ? new JSONObject(cClears.toString()) : new JSONObject();
        if (lClears != null) {
            Iterator<String> ck = lClears.keys();
            while (ck.hasNext()) {
                String k = ck.next();
                long lt = parseSafeTimestamp(lClears.opt(k));
                long ct = parseSafeTimestamp(mergedClears.opt(k));
                if (lt >= ct) mergedClears.put(k, lClears.opt(k));
            }
        }

        JSONObject result = new JSONObject();
        for (String col : collections) {
            String clearIso = mergedClears.optString(col, "");
            JSONArray localArr = filterClearedSafe(localSnapshot.optJSONArray(col), clearIso, localBackupTime);
            JSONArray cloudArr = cloudData != null ? filterClearedSafe(cloudData.optJSONArray(col), clearIso, cloudBackupTime) : null;
            if ("galleryItems".equals(col) && (cloudArr == null || cloudArr.length() == 0) && localArr != null && localArr.length() > 0) {
                result.put(col, localArr);
            } else {
                result.put(col, mergeArraysById(localArr, cloudArr, cloudBackupTime));
            }
        }

        JSONObject mergedSettings = new JSONObject();
        JSONObject first = (cloudBackupTime > localBackupTime) ? localSettings : cloudSettings;
        JSONObject second = (cloudBackupTime > localBackupTime) ? cloudSettings : localSettings;
        if (first != null) {
            Iterator<String> fk = first.keys();
            while (fk.hasNext()) {
                String k = fk.next();
                mergedSettings.put(k, first.opt(k));
            }
        }
        if (second != null) {
            Iterator<String> sk = second.keys();
            while (sk.hasNext()) {
                String k = sk.next();
                mergedSettings.put(k, second.opt(k));
            }
        }
        if (mergedClears.length() > 0) {
            mergedSettings.put("collectionsClears", mergedClears);
        }
        result.put("settings", mergedSettings);
        result.put("version", 4);
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        result.put("timestamp", sdf.format(new Date()));
        return result;
    }

    private JSONArray mergeArraysById(JSONArray localArr, JSONArray cloudArr, long cloudBackupTime) {
        Map<String, JSONObject> map = new LinkedHashMap<>();
        if (cloudArr != null) {
            for (int i = 0; i < cloudArr.length(); i++) {
                JSONObject item = cloudArr.optJSONObject(i);
                if (item != null && item.has("id")) {
                    map.put(String.valueOf(item.opt("id")), item);
                }
            }
        }
        if (localArr != null) {
            for (int i = 0; i < localArr.length(); i++) {
                JSONObject localItem = localArr.optJSONObject(i);
                if (localItem == null || !localItem.has("id")) continue;
                String id = String.valueOf(localItem.opt("id"));
                JSONObject cloudItem = map.get(id);
                if (cloudItem == null) {
                    map.put(id, localItem);
                } else {
                    long lRaw = getRecordEffectiveTime(localItem);
                    long cRaw = getRecordEffectiveTime(cloudItem);
                    boolean chooseLocal = true;
                    if (cRaw > lRaw) {
                        chooseLocal = false;
                    } else if (cRaw == 0L && lRaw > 0L && cloudBackupTime > lRaw) {
                        chooseLocal = false;
                    }
                    map.put(id, chooseLocal ? mergeRecordDetails(localItem, cloudItem) : mergeRecordDetails(cloudItem, localItem));
                }
            }
        }
        JSONArray out = new JSONArray();
        for (JSONObject obj : map.values()) {
            out.put(obj);
        }
        return out;
    }

    private int uploadDriveFileResilient(
            Context context,
            ProgressCallback callback,
            CancelCheck cancelCheck,
            String token,
            String existingFileId,
            String payloadJson,
            boolean showProgress
    ) throws Exception {
        byte[] bytes = payloadJson.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 240 * 1024) {
            try {
                int resCode = uploadResumableDriveFile(context, callback, cancelCheck, token, existingFileId, bytes, showProgress);
                if (resCode == 401 || (resCode >= 200 && resCode < 300)) {
                    return resCode;
                }
            } catch (Exception resumableErr) {
                Log.w(TAG, "Resumable upload fallback to multipart", resumableErr);
            }
        }
        for (int attempt = 0; attempt < 3; attempt++) {
            if (isWorkCancelled(cancelCheck)) return 503;
            try {
                notifyProgress(
                        context,
                        callback,
                        showProgress,
                        88,
                        "⚡ أندرو • المزامنة السحابية في الخلفية",
                        "جاري رفع البيانات المشفرة إلى Google Drive...",
                        true,
                        false,
                        false
                );
                int code = uploadDriveFile(token, existingFileId, payloadJson);
                if (code >= 200 && code < 300) {
                    notifyProgress(
                            context,
                            callback,
                            showProgress,
                            96,
                            "⚡ أندرو • المزامنة السحابية في الخلفية",
                            "جاري تأكيد حفظ النسخة السحابية...",
                            true,
                            false,
                            false
                    );
                    return code;
                }
                if (code == 401) {
                    return code;
                }
                if (code < 500 && code != 429 && code != 408) {
                    return code;
                }
            } catch (Exception e) {
                if (attempt == 2) throw e;
            }
            Thread.sleep(1500L * (attempt + 1));
        }
        return 503;
    }

    private int uploadResumableDriveFile(
            Context context,
            ProgressCallback callback,
            CancelCheck cancelCheck,
            String token,
            String existingFileId,
            byte[] bytes,
            boolean showProgress
    ) throws Exception {
        int totalBytes = bytes.length;
        String initUrl = (existingFileId != null)
                ? "https://www.googleapis.com/upload/drive/v3/files/" + existingFileId + "?uploadType=resumable"
                : "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable";

        JSONObject metadata = new JSONObject();
        metadata.put("name", BACKUP_FILENAME);
        metadata.put("mimeType", "application/json");

        int initCode;
        String sessionUri;
        HttpURLConnection initConn = null;
        try {
            initConn = (HttpURLConnection) new URL(initUrl).openConnection();
            initConn.setRequestMethod(existingFileId != null ? "PATCH" : "POST");
            initConn.setDoOutput(true);
            initConn.setConnectTimeout(25000);
            initConn.setReadTimeout(35000);
            initConn.setRequestProperty("Authorization", "Bearer " + token);
            initConn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            initConn.setRequestProperty("X-Upload-Content-Type", "application/json");
            initConn.setRequestProperty("X-Upload-Content-Length", String.valueOf(totalBytes));
            try (OutputStream os = initConn.getOutputStream()) {
                os.write(metadata.toString().getBytes(StandardCharsets.UTF_8));
            }
            initCode = initConn.getResponseCode();
            sessionUri = initConn.getHeaderField("Location");
        } finally {
            if (initConn != null) initConn.disconnect();
        }
        if (initCode == 401) return 401;
        if (initCode < 200 || initCode >= 300 || sessionUri == null || sessionUri.isEmpty()) {
            return initCode;
        }

        int chunkSize = 256 * 1024;
        int offset = 0;
        while (offset < totalBytes) {
            if (isWorkCancelled(cancelCheck)) return 503;
            int end = Math.min(offset + chunkSize, totalBytes);
            int len = end - offset;
            boolean uploaded = false;
            for (int attempt = 0; attempt < 4; attempt++) {
                if (isWorkCancelled(cancelCheck)) return 503;
                HttpURLConnection putConn = null;
                try {
                    putConn = (HttpURLConnection) new URL(sessionUri).openConnection();
                    putConn.setRequestMethod("PUT");
                    putConn.setDoOutput(true);
                    putConn.setConnectTimeout(25000);
                    putConn.setReadTimeout(60000);
                    putConn.setRequestProperty("Content-Type", "application/json");
                    putConn.setRequestProperty("Content-Range", "bytes " + offset + "-" + (end - 1) + "/" + totalBytes);
                    try (OutputStream os = putConn.getOutputStream()) {
                        os.write(bytes, offset, len);
                    }
                    int code = putConn.getResponseCode();
                    if (code == 401) return 401;
                    if (code >= 200 && code < 300) {
                        notifyProgress(context, callback, showProgress, 96, "⚡ أندرو • المزامنة السحابية في الخلفية", "جاري تأكيد حفظ النسخة السحابية...", true, false, false);
                        return code;
                    }
                    if (code == 308) {
                        String rangeHdr = putConn.getHeaderField("Range");
                        int nextOffset = end;
                        if (rangeHdr != null && rangeHdr.startsWith("bytes=")) {
                            int dashIdx = rangeHdr.lastIndexOf('-');
                            if (dashIdx > 0 && dashIdx + 1 < rangeHdr.length()) {
                                try {
                                    long parsedEnd = Long.parseLong(rangeHdr.substring(dashIdx + 1).trim());
                                    if (parsedEnd >= 0 && parsedEnd < totalBytes) {
                                        nextOffset = (int) (parsedEnd + 1);
                                    }
                                } catch (NumberFormatException ignored) {}
                            }
                        }
                        offset = nextOffset;
                        int pct = Math.min(95, 82 + Math.round((offset * 13f) / totalBytes));
                        notifyProgress(context, callback, showProgress, pct, "⚡ أندرو • المزامنة السحابية في الخلفية", "جاري الرفع المجزأ (" + Math.round((offset * 100f) / totalBytes) + "%)...", true, false, false);
                        uploaded = true;
                        break;
                    }
                } catch (Exception e) {
                    if (attempt == 3) throw e;
                } finally {
                    if (putConn != null) putConn.disconnect();
                }
                Thread.sleep(1500L * (attempt + 1));
            }
            if (!uploaded) return 503;
        }
        return 200;
    }

    private int uploadDriveFile(String token, String existingFileId, String payloadJson) throws Exception {
        String boundary = "-------andrewAndroidSync98765";
        JSONObject metadata = new JSONObject();
        metadata.put("name", BACKUP_FILENAME);
        metadata.put("mimeType", "application/json");

        String body = "--" + boundary + "\r\n" +
                "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
                metadata.toString() + "\r\n" +
                "--" + boundary + "\r\n" +
                "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
                payloadJson + "\r\n" +
                "--" + boundary + "--";

        String urlStr = (existingFileId != null)
                ? "https://www.googleapis.com/upload/drive/v3/files/" + existingFileId + "?uploadType=multipart"
                : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setRequestMethod(existingFileId != null ? "PATCH" : "POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(25000);
            conn.setReadTimeout(65000);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Content-Type", "multipart/related; boundary=\"" + boundary + "\"");

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }

            return conn.getResponseCode();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private HttpPostResult postJsonWithStatus(String urlStr, String jsonBody) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(25000);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(jsonBody.getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            InputStream stream = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
            return new HttpPostResult(code, readStream(stream));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private HttpPostResult postFormWithStatus(String urlStr, String formBody) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(25000);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(formBody.getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            InputStream stream = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
            return new HttpPostResult(code, readStream(stream));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private String readStream(InputStream is) throws Exception {
        if (is == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }
}
