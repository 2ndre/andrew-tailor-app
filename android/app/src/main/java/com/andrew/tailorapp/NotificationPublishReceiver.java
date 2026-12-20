package com.andrew.tailorapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Iterator;

public class NotificationPublishReceiver extends BroadcastReceiver {

    public static final String ACTION_PUBLISH_ALARM = "com.andrew.tailorapp.PUBLISH_BG_ALARM";
    private static final String ACTION_EXACT_ALARM_CHANGED = "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();

        PowerManager.WakeLock wakeLock = null;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Andrew:NotificationReceiverWakeLock");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(10_000L);
            }
        } catch (Exception ignored) {}

        try {
            // Restore alarms after reboot, quickboot, app update, time/timezone shift, user unlock, or exact alarm grant
            if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || "android.intent.action.USER_UNLOCKED".equals(action)
                || ACTION_EXACT_ALARM_CHANGED.equals(action)
                || "android.intent.action.QUICKBOOT_POWERON".equals(action)
                || "com.htc.intent.action.QUICKBOOT_POWERON".equals(action)) {
                restoreAlarms(context);
                return;
            }

            if (ACTION_PUBLISH_ALARM.equals(action)) {
                String payloadStr = intent.getStringExtra("payload");
                int id = intent.getIntExtra("id", (int) (System.currentTimeMillis() % 1000000));
                if (payloadStr == null || payloadStr.isEmpty()) return;

                try {
                    JSONObject item = new JSONObject(payloadStr);
                    JSONObject extra = item.optJSONObject("extra");
                    String type = extra != null ? extra.optString("type", "system") : "system";
                    String subType = extra != null ? extra.optString("subType", "") : "";
                    String targetId = extra != null ? extra.optString("targetId", extra.optString("id", "")) : "";
                    long now = System.currentTimeMillis();

                    if (!BackgroundNotificationPlugin.isTargetSuppressedInSnapshot(context, type, subType, targetId)) {
                        publishItem(context, id, item);
                        String alertKey = BackgroundNotificationPlugin.computeAlertKey(type, subType, targetId);
                        BackgroundNotificationPlugin.recordFiredAlert(
                            context,
                            alertKey,
                            id,
                            type,
                            subType,
                            targetId,
                            item.optString("title", "أندرو"),
                            item.optString("body", ""),
                            now
                        );
                    }

                    // Remove fired alarm from scheduled map synchronously
                    SharedPreferences prefs = context.getSharedPreferences(
                        BackgroundNotificationPlugin.PREFS_SCHEDULED,
                        Context.MODE_PRIVATE
                    );
                    JSONObject storedMap = new JSONObject(prefs.getString(BackgroundNotificationPlugin.KEY_SCHEDULED_MAP, "{}"));
                    storedMap.remove(String.valueOf(id));
                    prefs.edit().putString(BackgroundNotificationPlugin.KEY_SCHEDULED_MAP, storedMap.toString()).commit();

                    // Ensure continuous repeat alarms whenever app is not actively in foreground (closed or sleeping)
                    if (!BackgroundNotificationPlugin.isAppInForeground()) {
                        BackgroundNotificationPlugin.scheduleNextRepeatIfClosed(context, item, now);
                    }
                } catch (Exception ignored) {}
            }
        } finally {
            if (wakeLock != null) {
                try {
                    if (wakeLock.isHeld()) {
                        wakeLock.release();
                    }
                } catch (Exception ignored) {}
            }
        }
    }

    private void publishItem(Context context, int id, JSONObject item) {
        String title = item.optString("title", "أندرو");
        String body = item.optString("body", "");
        JSONObject extra = item.optJSONObject("extra");
        String type = extra != null ? extra.optString("type", "system") : "system";
        String subType = extra != null ? extra.optString("subType", "") : "";
        String targetId = extra != null ? extra.optString("targetId", extra.optString("id", "")) : "";
        String phone = extra != null ? extra.optString("phone", "") : "";
        String customerName = extra != null ? extra.optString("customerName", "") : "";
        int repeatHours = extra != null ? extra.optInt("repeatHours", 4) : 4;
        boolean silent = (extra != null && extra.optBoolean("silent", false)) || item.optBoolean("silent", false);
        JSONArray actions = item.optJSONArray("actions");

        BackgroundNotificationPlugin.displayNotification(
            context,
            id,
            title,
            body,
            type,
            subType,
            targetId,
            actions,
            phone,
            customerName,
            repeatHours,
            silent
        );
    }

    private void restoreAlarms(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(
            BackgroundNotificationPlugin.PREFS_SCHEDULED,
            Context.MODE_PRIVATE
        );
        try {
            JSONObject storedMap = new JSONObject(prefs.getString(BackgroundNotificationPlugin.KEY_SCHEDULED_MAP, "{}"));
            JSONObject extMap = new JSONObject(prefs.getString(BackgroundNotificationPlugin.KEY_EXT_LAST_FIRED, "{}"));
            long now = System.currentTimeMillis();
            long earliestFuture = Long.MAX_VALUE;
            JSONArray expiredKeys = new JSONArray();
            Iterator<String> keys = storedMap.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                JSONObject item = storedMap.optJSONObject(k);
                if (item == null) continue;
                int fallbackId = 0;
                try {
                    fallbackId = Integer.parseInt(k);
                } catch (NumberFormatException ignored) {}
                int id = item.optInt("id", fallbackId);
                long at = item.optLong("at", 0L);
                if (at > now) {
                    BackgroundNotificationPlugin.scheduleAlarmForItem(context, id, at, item);
                    if (at < earliestFuture) {
                        earliestFuture = at;
                    }
                } else {
                    if (at > 0 && (now - at) <= 12L * 3600L * 1000L) {
                        JSONObject extra = item.optJSONObject("extra");
                        String type = extra != null ? extra.optString("type", "system") : "system";
                        String subType = extra != null ? extra.optString("subType", "") : "";
                        String targetId = extra != null ? extra.optString("targetId", extra.optString("id", "")) : "";
                        String alertKey = BackgroundNotificationPlugin.computeAlertKey(type, subType, targetId);
                        long lastExt = extMap.optLong(alertKey, 0L);
                        if (!BackgroundNotificationPlugin.isTargetSuppressedInSnapshot(context, type, subType, targetId)
                            && lastExt < at - 30_000L) {
                            publishItem(context, id, item);
                            BackgroundNotificationPlugin.recordFiredAlert(
                                context,
                                alertKey,
                                id,
                                type,
                                subType,
                                targetId,
                                item.optString("title", "أندرو"),
                                item.optString("body", ""),
                                now
                            );
                            extMap.put(alertKey, now);
                        }
                    }
                    expiredKeys.put(k);
                }
            }
            if (expiredKeys.length() > 0) {
                for (int i = 0; i < expiredKeys.length(); i++) {
                    storedMap.remove(expiredKeys.optString(i));
                }
                prefs.edit().putString(BackgroundNotificationPlugin.KEY_SCHEDULED_MAP, storedMap.toString()).commit();
            }
            NotificationCheckJobService.schedulePeriodic(context);
            if (earliestFuture < Long.MAX_VALUE) {
                NotificationCheckJobService.scheduleWindow(context, earliestFuture);
            }
            BackgroundNotificationPlugin.evaluateAndPublishDueSnapshotAlerts(context);
        } catch (Exception ignored) {}
    }
}
