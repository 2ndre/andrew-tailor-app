package com.andrew.tailorapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import android.net.Uri;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

public class NotificationActionReceiver extends BroadcastReceiver {

    public static final String ACTION_NOTIFICATION_BUTTON = "com.andrew.tailorapp.NOTIFICATION_BUTTON_ACTION";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;

        int notifId = intent.getIntExtra("notifId", -1);
        String actionId = intent.getStringExtra("actionId");
        String type = intent.getStringExtra("type");
        String subType = intent.getStringExtra("subType");
        String targetId = intent.getStringExtra("targetId");
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String phone = intent.getStringExtra("phone");
        String customerName = intent.getStringExtra("customerName");
        int repeatHours = Math.max(1, intent.getIntExtra("repeatHours", 4));
        boolean silent = intent.getBooleanExtra("silent", false);
        String actionsJson = intent.getStringExtra("actionsJson");

        if (notifId != -1) {
            NotificationManagerCompat.from(context).cancel(notifId);
        }

        if (actionId == null || actionId.isEmpty()) return;

        // Cancel remaining alarms for completed/done/disabled targets immediately in background
        if ("complete_order".equals(actionId) || "done_note".equals(actionId) || "disable_item".equals(actionId)) {
            BackgroundNotificationPlugin.cancelAlarmsByTarget(context, targetId);
        }
        BackgroundNotificationPlugin.applyActionToNativeSnapshot(context, actionId, type, targetId, repeatHours);

        // If app is completely closed and user clicked a snooze/postpone button, schedule native snooze alarm right away
        if (!BackgroundNotificationPlugin.hasActiveBridge()) {
            long snoozeDelayMs = 0L;
            if ("snooze_test".equals(actionId)) {
                snoozeDelayMs = 60L * 1000L;
            } else if ("snooze_note".equals(actionId)) {
                snoozeDelayMs = 60L * 60L * 1000L;
            } else if ("snooze_inventory".equals(actionId)) {
                snoozeDelayMs = repeatHours * 60L * 60L * 1000L;
            } else if ("postpone_order".equals(actionId)) {
                BackgroundNotificationPlugin.cancelAlarmsByTarget(context, targetId);
                snoozeDelayMs = 48L * 60L * 60L * 1000L;
            }

            if (snoozeDelayMs > 0) {
                try {
                    long triggerAt = System.currentTimeMillis() + snoozeDelayMs;
                    int newId = (int) ((System.currentTimeMillis() / 1000L) % 1000000);
                    JSONObject item = new JSONObject();
                    item.put("id", newId);
                    item.put("title", "مؤجل: " + (title != null ? title : ""));
                    item.put("body", body != null ? body : "");
                    item.put("at", triggerAt);
                    JSONObject extra = new JSONObject();
                    extra.put("type", type != null ? type : "system");
                    extra.put("subType", subType != null ? subType : "");
                    extra.put("targetId", targetId != null ? targetId : "");
                    extra.put("phone", phone != null ? phone : "");
                    extra.put("customerName", customerName != null ? customerName : "");
                    extra.put("repeatHours", repeatHours);
                    extra.put("silent", silent);
                    item.put("extra", extra);
                    if (actionsJson != null && !actionsJson.isEmpty()) {
                        item.put("actions", new JSONArray(actionsJson));
                    }
                    BackgroundNotificationPlugin.scheduleAlarmForItem(context, newId, triggerAt, item);
                } catch (Exception ignored) {}
            }
        }

        // Build optional WhatsApp direct URL for postponed orders (opens WhatsApp directly, not Andrew Tailor)
        String whatsappUrl = "";
        String feedbackTitle = "✓ تم التنفيذ دون فتح التطبيق";
        String feedbackBody = "تم تطبيق الإجراء وحفظه بنجاح.";
        if ("complete_order".equals(actionId)) {
            feedbackTitle = "✅ تم تسليم الطلب";
            feedbackBody = (customerName != null && !customerName.isEmpty())
                ? "تم تحويل طلب «" + customerName + "» إلى تم التسليم."
                : "تم تحويل حالة الطلب إلى تم التسليم.";
        } else if ("postpone_order".equals(actionId)) {
            feedbackTitle = "↻ تم تأجيل الطلب يومين";
            feedbackBody = (customerName != null && !customerName.isEmpty())
                ? "تم تأجيل موعد طلب «" + customerName + "» وإعادة جدولة التذكير."
                : "تم تأجيل موعد التسليم يومين بنجاح.";
            if (phone != null && !phone.trim().isEmpty()) {
                String cleanPhone = phone
                    .replace('\u0660', '0').replace('\u0661', '1').replace('\u0662', '2')
                    .replace('\u0663', '3').replace('\u0664', '4').replace('\u0665', '5')
                    .replace('\u0666', '6').replace('\u0667', '7').replace('\u0668', '8')
                    .replace('\u0669', '9')
                    .replaceAll("\\D", "");
                if (cleanPhone.startsWith("00")) {
                    cleanPhone = cleanPhone.substring(2);
                }
                if (cleanPhone.length() == 11 && cleanPhone.startsWith("01")) {
                    cleanPhone = "2" + cleanPhone;
                } else if (
                    cleanPhone.length() == 10 &&
                    (cleanPhone.startsWith("10") ||
                     cleanPhone.startsWith("11") ||
                     cleanPhone.startsWith("12") ||
                     cleanPhone.startsWith("15"))
                ) {
                    cleanPhone = "20" + cleanPhone;
                }
                if (!cleanPhone.isEmpty()) {
                    try {
                        String msg = "مرحباً " + (customerName != null ? customerName : "") +
                            "، نعتذر عن التأخير، تم تأجيل موعد تسليم طلبك يومين لظروف العمل. شكراً لتفهمك.";
                        String encoded = URLEncoder.encode(msg, StandardCharsets.UTF_8.name()).replace("+", "%20");
                        whatsappUrl = "whatsapp://send?phone=" + cleanPhone + "&text=" + encoded;
                    } catch (Exception ignored) {}
                }
            }
        } else if ("done_note".equals(actionId)) {
            feedbackTitle = "✅ تم إنجاز الملاحظة";
            feedbackBody = "تم إنهاء تذكير الملاحظة دون فتح التطبيق.";
        } else if ("snooze_note".equals(actionId)) {
            feedbackTitle = "⏱ تم تأجيل الملاحظة ساعة";
            feedbackBody = "سيتم تذكيرك بالملاحظة بعد 60 دقيقة.";
        } else if ("disable_item".equals(actionId)) {
            feedbackTitle = "⊘ تم تعطيل تنبيهات الصنف";
            feedbackBody = "تم إيقاف تنبيهات نقص المخزون لهذا الصنف.";
        } else if ("snooze_inventory".equals(actionId)) {
            feedbackTitle = "⏱ تم تأجيل تنبيه المخزون";
            feedbackBody = "سيتم التذكير لاحقاً حسب وتيرة التنبيهات (" + repeatHours + " س).";
        } else if ("snooze_test".equals(actionId)) {
            feedbackTitle = "⏱ تم جدولة تذكير بعد دقيقة";
            feedbackBody = "سيصلك إشعار تجريبي جديد بعد 60 ثانية بالخلفية.";
        } else if ("mark_read".equals(actionId)) {
            feedbackTitle = "✅ تم تأكيد القراءة";
            feedbackBody = "تم تسجيل الإشعار كمقروء بدون فتح التطبيق.";
        }

        BackgroundNotificationPlugin.showActionFeedbackNotification(
            context,
            notifId > 0 ? notifId : (int) (System.currentTimeMillis() % 10000),
            feedbackTitle,
            feedbackBody,
            whatsappUrl
        );

        // Deliver directly to Capacitor Bridge if alive (app open or in background — WITHOUT opening MainActivity)
        if (BackgroundNotificationPlugin.hasActiveBridge()) {
            JSObject payload = new JSObject();
            payload.put("actionId", actionId);
            payload.put("type", type != null ? type : "system");
            payload.put("subType", subType != null ? subType : "");
            payload.put("targetId", targetId != null ? targetId : "");
            payload.put("title", title != null ? title : "");
            payload.put("body", body != null ? body : "");
            payload.put("phone", phone != null ? phone : "");
            payload.put("customerName", customerName != null ? customerName : "");
            payload.put("notifId", notifId);
            BackgroundNotificationPlugin.deliverActionToBridge(payload);
            return;
        }

        // App process is completely killed: persist action in SharedPreferences to apply on next boot/sync
        try {
            SharedPreferences prefs = context.getSharedPreferences(
                BackgroundNotificationPlugin.PREFS_ACTIONS,
                Context.MODE_PRIVATE
            );
            JSONArray queue = new JSONArray(prefs.getString(BackgroundNotificationPlugin.KEY_PENDING_ACTIONS, "[]"));
            JSONObject entry = new JSONObject();
            entry.put("actionId", actionId);
            entry.put("type", type != null ? type : "system");
            entry.put("subType", subType != null ? subType : "");
            entry.put("targetId", targetId != null ? targetId : "");
            entry.put("title", title != null ? title : "");
            entry.put("body", body != null ? body : "");
            entry.put("phone", phone != null ? phone : "");
            entry.put("customerName", customerName != null ? customerName : "");
            entry.put("timestamp", System.currentTimeMillis());
            queue.put(entry);
            prefs.edit().putString(BackgroundNotificationPlugin.KEY_PENDING_ACTIONS, queue.toString()).commit();
        } catch (Exception ignored) {}
    }
}
