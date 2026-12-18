package com.andrew.tailorapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONObject;

public class SyncBootReceiver extends BroadcastReceiver {
    private static final String TAG = "AndrewSyncBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Log.d(TAG, "Received boot/package event: " + action);

        SharedPreferences prefs = context.getSharedPreferences(
                BackgroundCloudSyncService.PREFS_NAME, Context.MODE_PRIVATE);
        String configStr = prefs.getString("config_json", null);
        if (configStr == null) return;

        try {
            JSONObject cfg = new JSONObject(configStr);
            String syncFrequency = cfg.optString("syncFrequency", "startup");
            boolean wifiOnly = cfg.optBoolean("wifiOnlySync", false);
            boolean isConnected = cfg.optBoolean("isConnected", false);

            if (isConnected && !"manual".equals(syncFrequency)) {
                BackgroundCloudSyncService.schedulePeriodicSync(context, syncFrequency, wifiOnly, true);
                boolean shouldRunNow =
                    prefs.getBoolean("deferred_sync_due", false) ||
                    ("realtime".equals(syncFrequency) && prefs.getBoolean("pending_upload", false)) ||
                    BackgroundCloudSyncService.isScheduleIntervalDue(prefs, syncFrequency);
                if (shouldRunNow) {
                    BackgroundCloudSyncService.scheduleImmediateSync(context, wifiOnly);
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed restoring background cloud sync job on boot", e);
        }
    }
}
