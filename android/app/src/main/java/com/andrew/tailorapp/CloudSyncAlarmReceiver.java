package com.andrew.tailorapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONObject;

public class CloudSyncAlarmReceiver extends BroadcastReceiver {
    private static final String TAG = "AndrewCloudSyncAlarm";
    public static final String ACTION_CLOUD_SYNC_ALARM = "com.andrew.tailorapp.ACTION_CLOUD_SYNC_ALARM";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        Log.d(TAG, "Received background cloud sync trigger: " + action);

        SharedPreferences prefs = context.getSharedPreferences(
                BackgroundCloudSyncService.PREFS_NAME, Context.MODE_PRIVATE);
        String configStr = prefs.getString("config_json", null);
        if (configStr == null) return;

        try {
            JSONObject cfg = new JSONObject(configStr);
            String syncFrequency = cfg.optString("syncFrequency", "realtime");
            boolean wifiOnly = cfg.optBoolean("wifiOnlySync", false);
            boolean isConnected = cfg.optBoolean("isConnected", false);
            boolean showProgress = cfg.optBoolean("showSyncProgressNotification", true);

            if (!isConnected || "manual".equals(syncFrequency)) {
                return;
            }

            boolean isAlarmTrigger = ACTION_CLOUD_SYNC_ALARM.equals(action);
            boolean hasDeferred = prefs.getBoolean("deferred_sync_due", false);
            boolean realtimePending = "realtime".equals(syncFrequency) && prefs.getBoolean("pending_upload", false);
            boolean hasPendingOrDeferred = hasDeferred || realtimePending;
            boolean scheduleDue = isAlarmTrigger && BackgroundCloudSyncService.isScheduleIntervalDue(prefs, syncFrequency);

            if (isAlarmTrigger) {
                // Re-arm the next closed-app alarm immediately
                BackgroundCloudSyncService.scheduleNextAlarm(context, syncFrequency);
            }

            if (!hasPendingOrDeferred && !scheduleDue) {
                return;
            }

            if (!BackgroundCloudSyncService.isNetworkAvailable(context)) {
                // Offline at scheduled sync time: mark deferred, notify user externally, and enqueue job waiting for network
                long now = System.currentTimeMillis();
                prefs.edit()
                        .putBoolean("deferred_sync_due", true)
                        .putLong("deferred_sync_at", now)
                        .putString("deferred_reason", "offline")
                        .putBoolean("force_sync_now", true)
                        .apply();
                if (showProgress) {
                    BackgroundNotificationPlugin.showSyncProgressNotification(
                            context,
                            0,
                            "⏳ أندرو • المزامنة السحابية مؤجلة",
                            "لا يوجد إنترنت عند موعد الجدولة — سيتم تنفيذ المزامنة تلقائياً فور عودة الشبكة.",
                            false,
                            false,
                            true
                    );
                }
                BackgroundCloudSyncService.scheduleImmediateSync(context, wifiOnly);
                return;
            }

            if (wifiOnly && !BackgroundCloudSyncService.isUnmeteredWifiAvailable(context)) {
                long now = System.currentTimeMillis();
                prefs.edit()
                        .putBoolean("deferred_sync_due", true)
                        .putLong("deferred_sync_at", now)
                        .putString("deferred_reason", "waiting-wifi")
                        .putBoolean("force_sync_now", true)
                        .apply();
                if (showProgress) {
                    BackgroundNotificationPlugin.showSyncProgressNotification(
                            context,
                            0,
                            "⏳ أندرو • المزامنة السحابية مؤجلة",
                            "بانتظار شبكة الواي فاي — سيتم استئناف المزامنة تلقائياً فور الاتصال.",
                            false,
                            false,
                            true
                    );
                }
                BackgroundCloudSyncService.scheduleImmediateSync(context, true);
                return;
            }

            // Network is available: execute sync immediately via ForegroundService/JobScheduler (even when app is closed)
            if (scheduleDue || hasPendingOrDeferred) {
                prefs.edit().putBoolean("force_sync_now", true).apply();
                CloudSyncForegroundService.startNativeSync(context, wifiOnly, showProgress);
            }
        } catch (Exception e) {
            Log.e(TAG, "Error handling cloud sync alarm/connectivity trigger", e);
        }
    }
}
