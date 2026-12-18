package com.andrew.tailorapp;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.util.Log;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class NotificationCheckJobService extends JobService {

    private static final String TAG = "AndrewNotifJob";
    public static final int JOB_ID_PERIODIC = 8003;
    public static final int JOB_ID_WINDOW = 8004;
    private static final ExecutorService jobExecutor = Executors.newSingleThreadExecutor();
    private volatile boolean isCancelled = false;

    public static void schedulePeriodic(Context context) {
        if (context == null) return;
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return;

        try {
            for (JobInfo existing : scheduler.getAllPendingJobs()) {
                if (existing != null && existing.getId() == JOB_ID_PERIODIC) {
                    return;
                }
            }

            ComponentName component = new ComponentName(context, NotificationCheckJobService.class);
            JobInfo.Builder builder = new JobInfo.Builder(JOB_ID_PERIODIC, component)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_NONE)
                .setPersisted(true);

            long intervalMs = 15L * 60L * 1000L;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                builder.setPeriodic(intervalMs, 5L * 60L * 1000L);
            } else {
                builder.setPeriodic(intervalMs);
            }

            int result = scheduler.schedule(builder.build());
            Log.d(TAG, "Scheduled periodic alert check job: " + (result == JobScheduler.RESULT_SUCCESS));
        } catch (Exception e) {
            Log.w(TAG, "Failed scheduling periodic alert job: " + e.getMessage());
        }
    }

    public static void scheduleWindow(Context context, long triggerAtMs) {
        if (context == null || triggerAtMs <= 0L) return;
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return;

        long now = System.currentTimeMillis();
        long delayMs = Math.max(1000L, triggerAtMs - now);
        long deadlineMs = Math.max(delayMs + 5L * 60L * 1000L, 60_000L);

        try {
            ComponentName component = new ComponentName(context, NotificationCheckJobService.class);
            JobInfo.Builder builder = new JobInfo.Builder(JOB_ID_WINDOW, component)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_NONE)
                .setMinimumLatency(delayMs)
                .setOverrideDeadline(deadlineMs)
                .setPersisted(true);

            int result = scheduler.schedule(builder.build());
            Log.d(TAG, "Scheduled window alert job in " + Math.max(1L, delayMs / 1000L) + "s: " + (result == JobScheduler.RESULT_SUCCESS));
        } catch (Exception e) {
            Log.w(TAG, "Failed scheduling window alert job: " + e.getMessage());
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        isCancelled = false;
        final Context appCtx = getApplicationContext();
        jobExecutor.execute(() -> {
            try {
                if (!isCancelled) {
                    BackgroundNotificationPlugin.evaluateAndPublishDueSnapshotAlerts(appCtx);
                }
            } catch (Exception e) {
                Log.w(TAG, "Notification check job error: " + e.getMessage());
            } finally {
                jobFinished(params, false);
            }
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        isCancelled = true;
        return true;
    }
}
