package com.andrew.tailorapp;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;

public class AndrewWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_WIDGET = "AndrewWidgetPrefs";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetIds == null) return;
        for (int appWidgetId : appWidgetIds) {
            updateWidgetInstance(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager, int appWidgetId, Bundle newOptions) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
        updateWidgetInstance(context, appWidgetManager, appWidgetId);
    }

    public static void updateAllWidgets(Context context) {
        if (context == null) return;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        ComponentName componentName = new ComponentName(context, AndrewWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(componentName);
        if (ids != null && ids.length > 0) {
            for (int id : ids) {
                updateWidgetInstance(context, manager, id);
            }
        }
    }

    private static void updateWidgetInstance(Context context, AppWidgetManager manager, int widgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_WIDGET, Context.MODE_PRIVATE);
        String shopName = prefs.getString("shopName", "أندرو");
        int todayDeliveries = prefs.getInt("todayDeliveries", 0);
        int urgentCount = prefs.getInt("urgentCount", 0);
        int activeCount = prefs.getInt("activeCount", 0);
        String todaySales = prefs.getString("todaySales", "0");
        boolean privacyMode = prefs.getBoolean("privacyMode", false);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.andrew_home_widget);
        Bitmap customLogo = BackgroundNotificationPlugin.getAppLogoBitmap(context);
        if (customLogo != null && !customLogo.isRecycled()) {
            int maxDim = 144;
            int w = customLogo.getWidth();
            int h = customLogo.getHeight();
            if (w > maxDim || h > maxDim) {
                float scale = Math.min((float) maxDim / Math.max(1, w), (float) maxDim / Math.max(1, h));
                customLogo = Bitmap.createScaledBitmap(
                    customLogo,
                    Math.max(1, Math.round(w * scale)),
                    Math.max(1, Math.round(h * scale)),
                    true
                );
            }
            views.setImageViewBitmap(R.id.widget_logo, customLogo);
        } else {
            views.setImageViewResource(R.id.widget_logo, R.mipmap.ic_launcher_round);
        }
        views.setTextViewText(R.id.widget_title, shopName);
        views.setTextViewText(R.id.widget_deliveries_count, String.valueOf(todayDeliveries));
        views.setTextViewText(R.id.widget_urgent_count, String.valueOf(urgentCount));
        views.setTextViewText(R.id.widget_active_count, String.valueOf(activeCount));
        views.setTextViewText(
            R.id.widget_sales_badge,
            privacyMode ? "اليوم: ••••" : "اليوم: " + todaySales + " ج.م"
        );

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        // Open main app
        Intent openAppIntent = new Intent(context, MainActivity.class);
        openAppIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(
            R.id.widget_header,
            PendingIntent.getActivity(context, 7001, openAppIntent, flags)
        );

        // Deliveries & Urgent stat boxes -> deliveries_today shortcut
        views.setOnClickPendingIntent(
            R.id.widget_stat_deliveries_box,
            createShortcutPendingIntent(context, "deliveries_today", 7002, flags)
        );
        views.setOnClickPendingIntent(
            R.id.widget_stat_urgent_box,
            createShortcutPendingIntent(context, "deliveries_today", 7003, flags)
        );
        views.setOnClickPendingIntent(
            R.id.widget_stat_active_box,
            createShortcutPendingIntent(context, "search", 7004, flags)
        );

        // Quick Barcode Camera (Instant, no full app load!)
        Intent scanIntent = new Intent(context, InstantBarcodeActivity.class);
        scanIntent.setAction("com.andrew.tailorapp.ACTION_INSTANT_BARCODE");
        scanIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(
            R.id.widget_btn_barcode,
            PendingIntent.getActivity(context, 7005, scanIntent, flags)
        );

        // Quick New Order
        views.setOnClickPendingIntent(
            R.id.widget_btn_new_order,
            createShortcutPendingIntent(context, "new_order", 7006, flags)
        );

        // Quick POS
        views.setOnClickPendingIntent(
            R.id.widget_btn_pos,
            createShortcutPendingIntent(context, "pos", 7007, flags)
        );

        // Quick Floating Expense
        Intent expenseIntent = new Intent(context, QuickEntryActivity.class);
        expenseIntent.setAction("com.andrew.tailorapp.ACTION_QUICK_ENTRY");
        expenseIntent.setData(Uri.parse("com.andrew.tailorapp://quick?mode=expense"));
        expenseIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(
            R.id.widget_btn_expense,
            PendingIntent.getActivity(context, 7008, expenseIntent, flags)
        );

        manager.updateAppWidget(widgetId, views);
    }

    private static PendingIntent createShortcutPendingIntent(Context context, String shortcut, int reqCode, int flags) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(Uri.parse("com.andrew.tailorapp://?shortcut=" + shortcut));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, reqCode, intent, flags);
    }
}
