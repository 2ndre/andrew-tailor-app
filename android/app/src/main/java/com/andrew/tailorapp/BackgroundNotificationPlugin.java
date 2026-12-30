package com.andrew.tailorapp;

import android.Manifest;
import android.accounts.Account;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.media.AudioAttributes;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.widget.RemoteViews;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.Bridge;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "BackgroundNotifications",
    permissions = {
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "postNotifications"
        )
    }
)
public class BackgroundNotificationPlugin extends Plugin {

    public static final String CHANNEL_ID = "urgent_alerts";
    public static final String CHANNEL_SILENT_ID = "urgent_alerts_silent";
    public static final String SYNC_CHANNEL_ID = "andrew_cloud_sync_live_v2";
    public static final String SYNC_STATUS_CHANNEL_ID = "cloud_sync_status_v2";
    public static final int SYNC_NOTIFICATION_ID = 9001;
    public static final String PREFS_ACTIONS = "AndrewBgActions";
    public static final String KEY_PENDING_ACTIONS = "pending_actions";
    public static final String PREFS_SCHEDULED = "AndrewScheduledNotifs";
    public static final String KEY_SCHEDULED_MAP = "scheduled_map";
    public static final String KEY_ALERT_SNAPSHOT = "alert_snapshot_json";
    public static final String KEY_EXT_LAST_FIRED = "ext_last_fired_json";
    public static final String KEY_FIRED_ALERTS = "fired_background_alerts_json";
    public static final String PREFS_BT_PRINTER = "AndrewBtPrinter";
    public static final String KEY_BT_ADDRESS = "bt_address";
    public static final String KEY_BT_NAME = "bt_name";
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final int REQ_BT_CONNECT_CODE = 44091;

    private static final ExecutorService btExecutor = Executors.newSingleThreadExecutor();
    private static final ExecutorService ioExecutor = Executors.newFixedThreadPool(2);
    private static final Object btLock = new Object();
    private static BluetoothSocket activeBtSocket = null;
    private static OutputStream activeBtOut = null;
    private static String activeBtAddress = null;
    private static String activeBtName = null;

    private static Bridge staticBridge = null;
    private static BackgroundNotificationPlugin staticInstance = null;
    private static volatile boolean isAppInForeground = false;
    private static final java.util.concurrent.ConcurrentHashMap<Integer, PluginCall> pendingRuntimePermCalls =
        new java.util.concurrent.ConcurrentHashMap<>();

    public static void handleRuntimePermissionResult(int requestCode, String[] permissions, int[] grantResults) {
        PluginCall pending = pendingRuntimePermCalls.remove(requestCode);
        if (pending == null) return;
        boolean granted = false;
        if (grantResults != null && grantResults.length > 0) {
            if (requestCode == 44093 && Build.VERSION.SDK_INT >= 33) {
                // On Android 13/14+, granting either full media or selected visual media counts as granted
                for (int r : grantResults) {
                    if (r == PackageManager.PERMISSION_GRANTED) {
                        granted = true;
                        break;
                    }
                }
            } else {
                granted = true;
                for (int r : grantResults) {
                    if (r != PackageManager.PERMISSION_GRANTED) {
                        granted = false;
                        break;
                    }
                }
            }
        }
        try {
            pending.resolve(
                new JSObject()
                    .put("granted", granted)
                    .put("requested", true)
                    .put("waitedForResult", true)
            );
        } catch (Exception ignored) {}
    }

    private void requestAndAwaitRuntimePerms(PluginCall call, int requestCode, String[] perms) {
        if (getActivity() == null) {
            call.resolve(new JSObject().put("granted", false).put("requested", false));
            return;
        }
        PluginCall prev = pendingRuntimePermCalls.put(requestCode, call);
        if (prev != null && prev != call) {
            try {
                prev.resolve(new JSObject().put("granted", false).put("requested", false));
            } catch (Exception ignored) {}
        }
        try {
            getActivity().runOnUiThread(() -> {
                try {
                    ActivityCompat.requestPermissions(getActivity(), perms, requestCode);
                } catch (Exception e) {
                    PluginCall p = pendingRuntimePermCalls.remove(requestCode);
                    if (p != null) {
                        p.resolve(new JSObject().put("granted", false).put("requested", false));
                    }
                }
            });
        } catch (Exception e) {
            PluginCall p = pendingRuntimePermCalls.remove(requestCode);
            if (p != null) {
                p.resolve(new JSObject().put("granted", false).put("requested", false));
            }
        }
    }

    @Override
    public void load() {
        super.load();
        staticBridge = this.bridge;
        staticInstance = this;
        ensureChannel(getContext());
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        isAppInForeground = true;
    }

    @Override
    protected void handleOnPause() {
        isAppInForeground = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        isAppInForeground = false;
        if (staticInstance == this) {
            staticInstance = null;
            staticBridge = null;
        }
        super.handleOnDestroy();
    }

    public static boolean isAppInForeground() {
        return isAppInForeground && hasActiveBridge();
    }

    public static boolean hasActiveBridge() {
        return staticBridge != null
            && staticInstance != null
            && staticBridge.getActivity() != null
            && !staticBridge.getActivity().isFinishing()
            && !staticBridge.getActivity().isDestroyed();
    }

    public static void deliverActionToBridge(JSObject data) {
        if (staticInstance != null) {
            staticInstance.notifyListeners("backgroundNotificationAction", data, true);
        }
    }

    public static void deliverQuickEntryQueued(JSObject data) {
        if (staticInstance != null) {
            staticInstance.notifyListeners("quickEntriesQueued", data, true);
        }
    }

    public static void deliverShareTargetToBridge(JSObject data) {
        if (staticInstance != null) {
            staticInstance.notifyListeners("shareTargetReceived", data, true);
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null && intent.hasExtra("bg_tap_type")) {
            JSObject tapData = new JSObject();
            tapData.put("actionId", "tap");
            tapData.put("type", intent.getStringExtra("bg_tap_type"));
            tapData.put("targetId", intent.getStringExtra("bg_tap_target_id"));
            tapData.put("title", intent.getStringExtra("bg_tap_title"));
            tapData.put("body", intent.getStringExtra("bg_tap_body"));
            notifyListeners("backgroundNotificationAction", tapData, true);
        }
    }

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "تنبيهات هامة",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("تنبيهات المواعيد والطلبات والمخزون بأزرار تفاعلية");
                channel.enableLights(true);
                channel.setLightColor(Color.parseColor("#F59E0B"));
                channel.enableVibration(true);
                Uri defaultSound = Settings.System.DEFAULT_NOTIFICATION_URI;
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                channel.setSound(defaultSound, attrs);
                nm.createNotificationChannel(channel);
            }
            if (nm.getNotificationChannel(CHANNEL_SILENT_ID) == null) {
                NotificationChannel silentChannel = new NotificationChannel(
                    CHANNEL_SILENT_ID,
                    "تنبيهات صامتة",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                silentChannel.setDescription("تنبيهات الطلبات والمخزون والملاحظات في الوضع الصامت");
                silentChannel.enableLights(true);
                silentChannel.setLightColor(Color.parseColor("#F59E0B"));
                silentChannel.enableVibration(false);
                silentChannel.setSound(null, null);
                nm.createNotificationChannel(silentChannel);
            }
            if (nm.getNotificationChannel(SYNC_CHANNEL_ID) == null) {
                NotificationChannel syncChannel = new NotificationChannel(
                    SYNC_CHANNEL_ID,
                    "شريط تقدم المزامنة السحابية الحديث",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                syncChannel.setDescription("يعرض شريط التقدم العصري للمزامنة السحابية حتى عند إغلاق التطبيق");
                syncChannel.enableVibration(false);
                syncChannel.setSound(null, null);
                syncChannel.setShowBadge(false);
                nm.createNotificationChannel(syncChannel);
            }
            if (nm.getNotificationChannel(SYNC_STATUS_CHANNEL_ID) == null) {
                NotificationChannel statusChannel = new NotificationChannel(
                    SYNC_STATUS_CHANNEL_ID,
                    "حالة اكتمال المزامنة السحابية",
                    NotificationManager.IMPORTANCE_HIGH
                );
                statusChannel.setDescription("إشعار اكتمال أو تعذر المزامنة السحابية بالخلفية");
                statusChannel.enableLights(true);
                statusChannel.setLightColor(Color.parseColor("#10B981"));
                statusChannel.setShowBadge(true);
                nm.createNotificationChannel(statusChannel);
            }
        }
    }

    private static final String CUSTOM_LOGO_FILENAME = "custom_app_logo.png";
    private static Bitmap cachedLogoBitmap = null;
    private static long cachedLogoLastModified = -1L;

    public static synchronized Bitmap getAppLogoBitmap(Context context) {
        if (context == null) return null;
        try {
            File customFile = new File(context.getFilesDir(), CUSTOM_LOGO_FILENAME);
            if (customFile.exists() && customFile.length() > 0) {
                long fileMod = customFile.lastModified();
                if (cachedLogoBitmap != null && !cachedLogoBitmap.isRecycled() && cachedLogoLastModified == fileMod) {
                    return cachedLogoBitmap;
                }
                Bitmap customBmp = BitmapFactory.decodeFile(customFile.getAbsolutePath());
                if (customBmp != null) {
                    int w = customBmp.getWidth();
                    int h = customBmp.getHeight();
                    int maxDim = 256;
                    if (w > maxDim || h > maxDim) {
                        float scale = Math.min((float) maxDim / Math.max(1, w), (float) maxDim / Math.max(1, h));
                        Bitmap scaled = Bitmap.createScaledBitmap(
                            customBmp,
                            Math.max(1, Math.round(w * scale)),
                            Math.max(1, Math.round(h * scale)),
                            true
                        );
                        if (scaled != customBmp) {
                            customBmp.recycle();
                            customBmp = scaled;
                        }
                    }
                    cachedLogoBitmap = customBmp;
                    cachedLogoLastModified = fileMod;
                    return customBmp;
                }
            }
        } catch (Exception ignored) {}
        try {
            SharedPreferences capPrefs = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
            String b64 = capPrefs.getString("andrew_dynamic_app_icon", capPrefs.getString("andrew_custom_brand_logo", ""));
            if (b64 != null && !b64.trim().isEmpty()) {
                String clean = b64.trim().replaceFirst("^data:image/[^;]+;base64,", "");
                byte[] decoded = Base64.decode(clean, Base64.DEFAULT);
                Bitmap bmp = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                if (bmp != null) {
                    cachedLogoBitmap = bmp;
                    cachedLogoLastModified = -2L;
                    return bmp;
                }
            }
        } catch (Exception ignored) {}

        if (cachedLogoBitmap != null && !cachedLogoBitmap.isRecycled() && cachedLogoLastModified <= 0L) {
            return cachedLogoBitmap;
        }
        try {
            int roundId = context.getResources().getIdentifier("ic_launcher_round", "mipmap", context.getPackageName());
            if (roundId != 0) {
                Bitmap bmp = BitmapFactory.decodeResource(context.getResources(), roundId);
                if (bmp != null) {
                    cachedLogoBitmap = bmp;
                    cachedLogoLastModified = 0L;
                    return bmp;
                }
            }
            int launcherId = context.getResources().getIdentifier("ic_launcher", "mipmap", context.getPackageName());
            if (launcherId != 0) {
                Bitmap bmp = BitmapFactory.decodeResource(context.getResources(), launcherId);
                if (bmp != null) {
                    cachedLogoBitmap = bmp;
                    cachedLogoLastModified = 0L;
                    return bmp;
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    public static final String PREFS_BRAND = "AndrewBrandPrefs";
    public static final String KEY_SPLASH_BG = "splash_bg_color";
    public static final String KEY_LOGO_BG = "logo_bg_color";
    public static final String KEY_LOGO_MASK = "logo_mask_color";
    public static final String KEY_PENDING_ALIAS = "pending_launcher_alias";
    public static final String KEY_ACTIVE_ALIAS = "active_launcher_alias";
    private static final String DEFAULT_LAUNCHER_ALIAS = ".MainActivityDefault";

    private static final class LauncherAliasDef {
        final String className;
        final String bgHex;
        final String maskId;
        LauncherAliasDef(String className, String bgHex, String maskId) {
            this.className = className;
            this.bgHex = bgHex;
            this.maskId = maskId;
        }
    }

    private static final LauncherAliasDef[] LAUNCHER_ALIASES = new LauncherAliasDef[] {
        new LauncherAliasDef(".MainActivityDefault", "#000000", "gold"),
        new LauncherAliasDef(".IconBgNavy", "#0f172a", "gold"),
        new LauncherAliasDef(".IconBgMidnight", "#020617", "gold"),
        new LauncherAliasDef(".IconBgBlack", "#000000", "gold"),
        new LauncherAliasDef(".IconBgSlate", "#1e293b", "gold"),
        new LauncherAliasDef(".IconBgIndigo", "#1e1b4b", "gold"),
        new LauncherAliasDef(".IconBgEmerald", "#062c21", "gold"),
        new LauncherAliasDef(".IconBgAmber", "#451a03", "gold"),
        new LauncherAliasDef(".IconBgStone", "#1c1917", "gold"),
        new LauncherAliasDef(".IconBgCream", "#fef3c7", "gold"),
        new LauncherAliasDef(".IconBgWhite", "#ffffff", "gold"),
        new LauncherAliasDef(".IconMaskSilver", "#0f172a", "silver"),
        new LauncherAliasDef(".IconMaskRoseGold", "#0f172a", "rose_gold"),
        new LauncherAliasDef(".IconMaskEmerald", "#0f172a", "emerald"),
        new LauncherAliasDef(".IconMaskBronze", "#0f172a", "bronze"),
        new LauncherAliasDef(".IconMaskRoyalBlue", "#0f172a", "royal_blue"),
        new LauncherAliasDef(".IconMaskWhite", "#0f172a", "white"),
        new LauncherAliasDef(".IconMaskBlack", "#ffffff", "black"),
    };

    private static boolean isValidHexColor(String value) {
        return value != null && value.trim().matches("^#[0-9a-fA-F]{6}$");
    }

    private static double colorDistanceSq(int c1, int c2) {
        int dr = Color.red(c1) - Color.red(c2);
        int dg = Color.green(c1) - Color.green(c2);
        int db = Color.blue(c1) - Color.blue(c2);
        return dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
    }

    private static String normalizeMaskId(String maskColor) {
        if (maskColor == null || maskColor.trim().isEmpty()) return "gold";
        String m = maskColor.trim().toLowerCase(Locale.US);
        switch (m) {
            case "gold":
            case "silver":
            case "rose_gold":
            case "emerald":
            case "bronze":
            case "royal_blue":
            case "white":
            case "black":
                return m;
            default:
                if (isValidHexColor(m)) {
                    int target = Color.parseColor(m);
                    String[] ids = new String[] { "gold", "silver", "rose_gold", "emerald", "bronze", "royal_blue", "white", "black" };
                    int[] reps = new int[] {
                        Color.parseColor("#fbbf24"),
                        Color.parseColor("#cbd5e1"),
                        Color.parseColor("#fb7185"),
                        Color.parseColor("#10b981"),
                        Color.parseColor("#d97706"),
                        Color.parseColor("#3b82f6"),
                        Color.parseColor("#ffffff"),
                        Color.parseColor("#000000"),
                    };
                    double bestDist = Double.MAX_VALUE;
                    String bestId = "gold";
                    for (int i = 0; i < ids.length; i++) {
                        double d = colorDistanceSq(target, reps[i]);
                        if (d < bestDist) {
                            bestDist = d;
                            bestId = ids[i];
                        }
                    }
                    return bestId;
                }
                return "gold";
        }
    }

    public static String resolveBestLauncherAlias(String logoBgColor, String splashBgColor, String logoMaskColor) {
        String cleanLogoBg = logoBgColor != null ? logoBgColor.trim().toLowerCase(Locale.US) : "";
        String cleanSplashBg = splashBgColor != null ? splashBgColor.trim().toLowerCase(Locale.US) : "";
        String maskId = normalizeMaskId(logoMaskColor);

        boolean logoBgIsDefault = cleanLogoBg.isEmpty() || "transparent".equals(cleanLogoBg);
        boolean splashBgIsDefault = cleanSplashBg.isEmpty() || "#0f172a".equals(cleanSplashBg);
        if (logoBgIsDefault && splashBgIsDefault && "gold".equals(maskId)) {
            return DEFAULT_LAUNCHER_ALIAS;
        }

        String tileBg = isValidHexColor(cleanLogoBg)
            ? cleanLogoBg
            : (isValidHexColor(cleanSplashBg) ? cleanSplashBg : "#0f172a");

        // 1. Exact mask + background match (preserves user's chosen mask color cleanly)
        if (!"gold".equals(maskId)) {
            String bestMaskAlias = null;
            for (LauncherAliasDef def : LAUNCHER_ALIASES) {
                if (def.className.startsWith(".IconMask") && def.maskId.equals(maskId)) {
                    bestMaskAlias = def.className;
                    break;
                }
            }
            if (bestMaskAlias != null) {
                if (logoBgIsDefault) {
                    return bestMaskAlias;
                }
                if ("black".equals(maskId) && "#ffffff".equals(tileBg)) {
                    return bestMaskAlias;
                }
                if (!"black".equals(maskId) && (
                    "#0f172a".equals(tileBg) ||
                    "#020617".equals(tileBg) ||
                    "#000000".equals(tileBg) ||
                    "#1e293b".equals(tileBg)
                )) {
                    return bestMaskAlias;
                }
            }
        }

        // 2. Exact or closest background color match among gold-logo background aliases
        int targetColor = Color.parseColor(tileBg);
        double bestDist = Double.MAX_VALUE;
        String bestBgAlias = ".IconBgNavy";
        for (LauncherAliasDef def : LAUNCHER_ALIASES) {
            if (!def.className.startsWith(".IconBg")) continue;
            if (def.bgHex.equalsIgnoreCase(tileBg)) {
                return def.className;
            }
            double d = colorDistanceSq(targetColor, Color.parseColor(def.bgHex));
            if (d < bestDist) {
                bestDist = d;
                bestBgAlias = def.className;
            }
        }
        return bestBgAlias;
    }

    public static String getCurrentEnabledLauncherAlias(Context context) {
        if (context == null) return DEFAULT_LAUNCHER_ALIAS;
        PackageManager pm = context.getPackageManager();
        String pkg = context.getPackageName();
        for (LauncherAliasDef def : LAUNCHER_ALIASES) {
            ComponentName cn = new ComponentName(pkg, pkg + def.className);
            int state = pm.getComponentEnabledSetting(cn);
            if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                return def.className;
            }
            if (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && DEFAULT_LAUNCHER_ALIAS.equals(def.className)) {
                return def.className;
            }
        }
        return DEFAULT_LAUNCHER_ALIAS;
    }

    public static void applyPendingLauncherAliasIfNeeded(Context context) {
        if (context == null) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_BRAND, Context.MODE_PRIVATE);
            String pending = prefs.getString(KEY_PENDING_ALIAS, "");
            if (pending == null || pending.trim().isEmpty()) return;
            pending = pending.trim();

            boolean validAlias = false;
            for (LauncherAliasDef def : LAUNCHER_ALIASES) {
                if (def.className.equals(pending)) {
                    validAlias = true;
                    break;
                }
            }
            if (!validAlias) {
                prefs.edit().remove(KEY_PENDING_ALIAS).apply();
                return;
            }

            PackageManager pm = context.getPackageManager();
            String pkg = context.getPackageName();
            String current = getCurrentEnabledLauncherAlias(context);
            if (pending.equals(current)) {
                prefs.edit()
                    .putString(KEY_ACTIVE_ALIAS, pending)
                    .remove(KEY_PENDING_ALIAS)
                    .apply();
                return;
            }

            // Enable target FIRST so app never disappears from launcher
            ComponentName targetCn = new ComponentName(pkg, pkg + pending);
            pm.setComponentEnabledSetting(
                targetCn,
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            );

            // Disable every other alias
            for (LauncherAliasDef def : LAUNCHER_ALIASES) {
                if (def.className.equals(pending)) continue;
                ComponentName otherCn = new ComponentName(pkg, pkg + def.className);
                int otherState = pm.getComponentEnabledSetting(otherCn);
                boolean shouldDisable = otherState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                    || (otherState == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && DEFAULT_LAUNCHER_ALIAS.equals(def.className));
                if (shouldDisable) {
                    pm.setComponentEnabledSetting(
                        otherCn,
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP
                    );
                }
            }

            prefs.edit()
                .putString(KEY_ACTIVE_ALIAS, pending)
                .remove(KEY_PENDING_ALIAS)
                .apply();
        } catch (Exception ignored) {}
    }

    public static void applySavedBrandWindowColors(Activity activity) {
        if (activity == null) return;
        try {
            SharedPreferences prefs = activity.getSharedPreferences(PREFS_BRAND, Context.MODE_PRIVATE);
            String splashHex = prefs.getString(KEY_SPLASH_BG, "");
            if (isValidHexColor(splashHex)) {
                applyNativeBrandWindowColors(activity, splashHex);
            }
        } catch (Exception ignored) {}
    }

    public static void applyNativeBrandWindowColors(Activity activity, String hexColor) {
        if (activity == null || !isValidHexColor(hexColor)) return;
        final int color = Color.parseColor(hexColor.trim());
        final double luminance = (0.299 * Color.red(color) + 0.587 * Color.green(color) + 0.114 * Color.blue(color));
        final boolean isLight = luminance > 170.0;
        activity.runOnUiThread(() -> {
            try {
                if (activity.isFinishing() || activity.isDestroyed()) return;
                if (activity.getWindow() != null) {
                    activity.getWindow().setBackgroundDrawable(new ColorDrawable(color));
                    activity.getWindow().setStatusBarColor(color);
                    activity.getWindow().setNavigationBarColor(color);
                    WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(
                        activity.getWindow(),
                        activity.getWindow().getDecorView()
                    );
                    controller.setAppearanceLightStatusBars(isLight);
                    controller.setAppearanceLightNavigationBars(isLight);
                }
                if (staticBridge != null && staticBridge.getWebView() != null) {
                    staticBridge.getWebView().setBackgroundColor(color);
                }
                try {
                    String taskLabel = null;
                    try {
                        taskLabel = activity.getString(R.string.app_name);
                    } catch (Exception ignored) {}
                    Bitmap taskIcon = getAppLogoBitmap(activity.getApplicationContext());
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        ActivityManager.TaskDescription.Builder tdBuilder =
                            new ActivityManager.TaskDescription.Builder()
                                .setPrimaryColor(color)
                                .setBackgroundColor(color)
                                .setStatusBarColor(color)
                                .setNavigationBarColor(color);
                        if (taskLabel != null && !taskLabel.isEmpty()) {
                            tdBuilder.setLabel(taskLabel);
                        }
                        activity.setTaskDescription(tdBuilder.build());
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        activity.setTaskDescription(
                            new ActivityManager.TaskDescription(
                                taskLabel != null ? taskLabel : "أندرو",
                                taskIcon,
                                color
                            )
                        );
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        activity.setTaskDescription(
                            new ActivityManager.TaskDescription(
                                taskLabel != null ? taskLabel : "أندرو",
                                taskIcon,
                                color
                            )
                        );
                    }
                } catch (Exception ignored) {}
            } catch (Exception ignored) {}
        });
    }

    private void persistBrandColorsAndQueueAlias(Context context, String logoBgColor, String splashBgColor, String logoMaskColor) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_BRAND, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();
        String effLogoBg = logoBgColor != null ? logoBgColor.trim() : prefs.getString(KEY_LOGO_BG, "transparent");
        String effSplashBg = splashBgColor != null && isValidHexColor(splashBgColor)
            ? splashBgColor.trim()
            : prefs.getString(KEY_SPLASH_BG, "#0f172a");
        String effMask = logoMaskColor != null && !logoMaskColor.trim().isEmpty()
            ? logoMaskColor.trim()
            : prefs.getString(KEY_LOGO_MASK, "gold");

        ed.putString(KEY_LOGO_BG, effLogoBg);
        ed.putString(KEY_SPLASH_BG, effSplashBg);
        ed.putString(KEY_LOGO_MASK, effMask);

        String targetAlias = resolveBestLauncherAlias(effLogoBg, effSplashBg, effMask);
        String currentAlias = getCurrentEnabledLauncherAlias(context);
        if (!targetAlias.equals(currentAlias)) {
            ed.putString(KEY_PENDING_ALIAS, targetAlias);
        } else {
            ed.putString(KEY_ACTIVE_ALIAS, currentAlias);
            ed.remove(KEY_PENDING_ALIAS);
        }
        ed.apply();

        if (getActivity() != null && isValidHexColor(effSplashBg)) {
            applyNativeBrandWindowColors(getActivity(), effSplashBg);
        }
    }

    @PluginMethod
    public void setMainLauncherIcon(PluginCall call) {
        Context context = getContext();
        String logoBgColor = call.getString("logoBgColor", "transparent");
        String splashBgColor = call.getString("splashBgColor", "#0f172a");
        String logoMaskColor = call.getString("logoMaskColor", "gold");
        boolean applyNow = call.getBoolean("applyNow", false);

        try {
            persistBrandColorsAndQueueAlias(context, logoBgColor, splashBgColor, logoMaskColor);
            AndrewWidgetProvider.updateAllWidgets(context);

            String targetAlias = resolveBestLauncherAlias(logoBgColor, splashBgColor, logoMaskColor);
            String currentAlias = getCurrentEnabledLauncherAlias(context);
            boolean changed = !targetAlias.equals(currentAlias);
            boolean appliedImmediately = false;

            if (applyNow && changed) {
                applyPendingLauncherAliasIfNeeded(context);
                currentAlias = getCurrentEnabledLauncherAlias(context);
                appliedImmediately = targetAlias.equals(currentAlias);
            }

            call.resolve(
                new JSObject()
                    .put("supported", true)
                    .put("updated", true)
                    .put("alias", targetAlias)
                    .put("currentAlias", currentAlias)
                    .put("changed", changed)
                    .put("appliedImmediately", appliedImmediately)
                    .put("scheduledOnExit", changed && !appliedImmediately)
                    .put("splashBgColor", splashBgColor)
                    .put("logoBgColor", logoBgColor)
                    .put("logoMaskColor", logoMaskColor)
            );
        } catch (Exception e) {
            call.resolve(
                new JSObject()
                    .put("supported", false)
                    .put("updated", false)
                    .put("error", e.getMessage())
            );
        }
    }

    @PluginMethod
    public void setCustomAppLogo(PluginCall call) {
        Context context = getContext();
        String rawBase64 = call.getString("logoBase64", "");
        String logoBgColor = call.getString("logoBgColor", null);
        String splashBgColor = call.getString("splashBgColor", null);
        String logoMaskColor = call.getString("logoMaskColor", null);
        File customFile = new File(context.getFilesDir(), CUSTOM_LOGO_FILENAME);

        if (logoBgColor != null || splashBgColor != null || logoMaskColor != null) {
            persistBrandColorsAndQueueAlias(context, logoBgColor, splashBgColor, logoMaskColor);
        }

        if (rawBase64 == null || rawBase64.trim().isEmpty()) {
            try {
                if (customFile.exists()) customFile.delete();
            } catch (Exception ignored) {}
            cachedLogoBitmap = null;
            cachedLogoLastModified = -1L;
            AndrewWidgetProvider.updateAllWidgets(context);
            call.resolve(new JSObject().put("updated", true).put("cleared", true));
            return;
        }

        try {
            String cleanBase64 = rawBase64.trim().replaceFirst("^data:image/[^;]+;base64,", "");
            byte[] decoded = Base64.decode(cleanBase64, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
            if (bmp == null) {
                call.resolve(new JSObject().put("updated", false));
                return;
            }
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            int maxDim = 512;
            if (w > maxDim || h > maxDim) {
                float scale = Math.min((float) maxDim / Math.max(1, w), (float) maxDim / Math.max(1, h));
                Bitmap scaled = Bitmap.createScaledBitmap(
                    bmp,
                    Math.max(1, Math.round(w * scale)),
                    Math.max(1, Math.round(h * scale)),
                    true
                );
                if (scaled != bmp) {
                    bmp.recycle();
                    bmp = scaled;
                }
            }
            try (FileOutputStream fos = new FileOutputStream(customFile)) {
                bmp.compress(Bitmap.CompressFormat.PNG, 100, fos);
                fos.flush();
            }
            bmp.recycle();
            cachedLogoBitmap = null;
            cachedLogoLastModified = -1L;
            AndrewWidgetProvider.updateAllWidgets(context);
            call.resolve(new JSObject().put("updated", true).put("cleared", false));
        } catch (Exception e) {
            call.resolve(new JSObject().put("updated", false).put("error", e.getMessage()));
        }
    }

    public static void showSyncProgressNotification(
        Context context,
        int progress,
        String title,
        String message,
        boolean ongoing,
        boolean isError
    ) {
        showSyncProgressNotification(context, progress, title, message, ongoing, isError, false);
    }

    public static Notification buildSyncProgressNotification(
        Context context,
        int progress,
        String title,
        String message,
        boolean ongoing,
        boolean isError,
        boolean isDeferred
    ) {
        ensureChannel(context);

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setAction(Intent.ACTION_MAIN);
        tapIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentPendingIntent = PendingIntent.getActivity(
            context,
            SYNC_NOTIFICATION_ID,
            tapIntent,
            pendingFlags
        );

        int smallIconRes = context.getResources().getIdentifier("ic_stat_icon", "drawable", context.getPackageName());
        if (smallIconRes == 0) {
            smallIconRes = context.getApplicationInfo().icon;
        }
        if (smallIconRes == 0) {
            smallIconRes = android.R.drawable.stat_sys_upload;
        }

        int pct = Math.max(0, Math.min(100, progress));
        String safeTitle = title != null && !title.isEmpty() ? title : "⚡ أندرو • المزامنة السحابية الذكية";
        String safeMessage = message != null ? message : "";
        String channelToUse = (ongoing && !isError && !isDeferred) ? SYNC_CHANNEL_ID : SYNC_STATUS_CHANNEL_ID;
        int accentColor = isError
            ? Color.parseColor("#EF4444")
            : (isDeferred
                ? Color.parseColor("#38BDF8")
                : (!ongoing && pct >= 100 ? Color.parseColor("#10B981") : Color.parseColor("#F59E0B")));

        String badgeText = isError
            ? "تنبيه"
            : (isDeferred ? "مؤجلة" : (pct >= 100 && !ongoing ? "100% ✓" : pct + "%"));
        boolean isNightMode = (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
        int badgeColor = isError
            ? Color.parseColor(isNightMode ? "#FCA5A5" : "#DC2626")
            : (isDeferred
                ? Color.parseColor(isNightMode ? "#38BDF8" : "#0284C7")
                : (!ongoing && pct >= 100
                    ? Color.parseColor(isNightMode ? "#34D399" : "#059669")
                    : Color.parseColor(isNightMode ? "#FBBF24" : "#B45309")));

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelToUse)
            .setSmallIcon(smallIconRes)
            .setColor(accentColor)
            .setContentTitle(safeTitle)
            .setContentText(safeMessage)
            .setContentIntent(contentPendingIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        Bitmap logoBitmap = getAppLogoBitmap(context);
        if (logoBitmap != null) {
            builder.setLargeIcon(logoBitmap);
        }

        try {
            RemoteViews compactView = new RemoteViews(context.getPackageName(), R.layout.notification_cloud_sync);
            RemoteViews expandedView = new RemoteViews(context.getPackageName(), R.layout.notification_cloud_sync_expanded);

            RemoteViews[] views = new RemoteViews[] { compactView, expandedView };
            for (RemoteViews rv : views) {
                rv.setTextViewText(R.id.sync_notif_title, safeTitle);
                rv.setTextViewText(R.id.sync_notif_message, safeMessage);
                rv.setTextViewText(R.id.sync_notif_percent_badge, badgeText);
                rv.setTextColor(R.id.sync_notif_percent_badge, badgeColor);
                rv.setProgressBar(R.id.sync_notif_progress_bar, 100, isDeferred ? 0 : pct, ongoing && pct <= 5);
            }
            expandedView.setTextViewText(
                R.id.sync_notif_subtitle,
                isDeferred
                    ? "بانتظار الإنترنت — ستبدأ تلقائياً فور عودة الاتصال"
                    : (isError
                        ? "تعذر الاتصال — سيتم إعادة المحاولة تلقائياً"
                        : "مزامنة ثنائية آمنة تعمل حتى عند إغلاق التطبيق")
            );

            builder
                .setCustomContentView(compactView)
                .setCustomBigContentView(expandedView)
                .setStyle(new NotificationCompat.DecoratedCustomViewStyle());
        } catch (Exception layoutErr) {
            builder.setStyle(new NotificationCompat.BigTextStyle().bigText(safeMessage));
        }

        if (ongoing) {
            builder
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
        } else {
            builder
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setOngoing(false)
                .setAutoCancel(true);
        }

        return builder.build();
    }

    public static void showSyncProgressNotification(
        Context context,
        int progress,
        String title,
        String message,
        boolean ongoing,
        boolean isError,
        boolean isDeferred
    ) {
        Notification notification = buildSyncProgressNotification(
            context,
            progress,
            title,
            message,
            ongoing,
            isError,
            isDeferred
        );
        NotificationManagerCompat nm = NotificationManagerCompat.from(context);
        try {
            nm.notify(SYNC_NOTIFICATION_ID, notification);
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS permission missing
        }
    }

    public static void showActionFeedbackNotification(
        Context context,
        int notifId,
        String title,
        String message,
        String whatsappUrl
    ) {
        ensureChannel(context);
        int smallIconRes = context.getResources().getIdentifier("ic_stat_icon", "drawable", context.getPackageName());
        if (smallIconRes == 0) {
            smallIconRes = context.getApplicationInfo().icon;
        }
        if (smallIconRes == 0) {
            smallIconRes = android.R.drawable.ic_dialog_info;
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, SYNC_STATUS_CHANNEL_ID)
            .setSmallIcon(smallIconRes)
            .setColor(Color.parseColor("#10B981"))
            .setContentTitle(title != null && !title.isEmpty() ? title : "✓ تم التنفيذ بالخلفية")
            .setContentText(message != null ? message : "")
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setSilent(true)
            .setAutoCancel(true)
            .setTimeoutAfter(5500);

        Bitmap feedbackLogo = getAppLogoBitmap(context);
        if (feedbackLogo != null) {
            builder.setLargeIcon(feedbackLogo);
        }

        if (whatsappUrl != null && !whatsappUrl.isEmpty()) {
            String waPkg = findInstalledWhatsAppPackage(context);
            String resolvedWaUrl = whatsappUrl;
            if (waPkg == null && resolvedWaUrl.startsWith("whatsapp://")) {
                resolvedWaUrl = resolvedWaUrl.replaceFirst("^whatsapp://send", "https://api.whatsapp.com/send");
            }
            Intent waIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(resolvedWaUrl));
            if (waPkg != null) {
                waIntent.setPackage(waPkg);
            }
            waIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent waPi = PendingIntent.getActivity(context, notifId + 70000, waIntent, flags);
            builder.addAction(0, "💬 مراسلة العميل واتساب", waPi);
        }

        NotificationManagerCompat nm = NotificationManagerCompat.from(context);
        try {
            nm.notify(notifId + 50000, builder.build());
        } catch (SecurityException ignored) {}
    }

    public static void displayNotification(
        Context context,
        int notifId,
        String title,
        String body,
        String type,
        String subType,
        String targetId,
        JSONArray actionsArray,
        String phone,
        String customerName,
        int repeatHours,
        boolean silent
    ) {
        ensureChannel(context);

        // Tap notification body -> opens app
        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setAction(Intent.ACTION_MAIN);
        tapIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        tapIntent.putExtra("bg_tap_type", type != null ? type : "system");
        tapIntent.putExtra("bg_tap_target_id", targetId != null ? targetId : "");
        tapIntent.putExtra("bg_tap_title", title != null ? title : "");
        tapIntent.putExtra("bg_tap_body", body != null ? body : "");

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent contentPendingIntent = PendingIntent.getActivity(
            context,
            notifId,
            tapIntent,
            pendingFlags
        );

        int smallIconRes = context.getResources().getIdentifier("ic_stat_icon", "drawable", context.getPackageName());
        if (smallIconRes == 0) {
            smallIconRes = context.getApplicationInfo().icon;
        }
        if (smallIconRes == 0) {
            smallIconRes = android.R.drawable.ic_dialog_info;
        }

        String channelToUse = silent ? CHANNEL_SILENT_ID : CHANNEL_ID;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelToUse)
            .setSmallIcon(smallIconRes)
            .setColor(Color.parseColor("#F59E0B"))
            .setContentTitle(title != null ? title : "أندرو")
            .setContentText(body != null ? body : "")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
            .setPriority(silent ? NotificationCompat.PRIORITY_DEFAULT : NotificationCompat.PRIORITY_HIGH)
            .setSilent(silent)
            .setAutoCancel(true)
            .setContentIntent(contentPendingIntent);

        Bitmap logoBitmap = getAppLogoBitmap(context);
        if (logoBitmap != null) {
            builder.setLargeIcon(logoBitmap);
        }

        // Add Broadcast-based Action Buttons (execute in background WITHOUT opening the app)
        if (actionsArray != null) {
            for (int i = 0; i < actionsArray.length(); i++) {
                JSONObject act = actionsArray.optJSONObject(i);
                if (act == null) continue;
                String actId = act.optString("id", "");
                String actTitle = act.optString("title", "");
                if (actId.isEmpty() || actTitle.isEmpty()) continue;

                Intent broadcastIntent = new Intent(context, NotificationActionReceiver.class);
                broadcastIntent.setAction(NotificationActionReceiver.ACTION_NOTIFICATION_BUTTON);
                broadcastIntent.putExtra("notifId", notifId);
                broadcastIntent.putExtra("actionId", actId);
                broadcastIntent.putExtra("type", type != null ? type : "system");
                broadcastIntent.putExtra("subType", subType != null ? subType : "");
                broadcastIntent.putExtra("targetId", targetId != null ? targetId : "");
                broadcastIntent.putExtra("title", title != null ? title : "");
                broadcastIntent.putExtra("body", body != null ? body : "");
                broadcastIntent.putExtra("phone", phone != null ? phone : "");
                broadcastIntent.putExtra("customerName", customerName != null ? customerName : "");
                broadcastIntent.putExtra("repeatHours", repeatHours);
                broadcastIntent.putExtra("silent", silent);
                broadcastIntent.putExtra("actionsJson", actionsArray.toString());

                int reqCode = (notifId * 31) + actId.hashCode();
                PendingIntent actionPendingIntent = PendingIntent.getBroadcast(
                    context,
                    reqCode,
                    broadcastIntent,
                    pendingFlags
                );

                builder.addAction(0, actTitle, actionPendingIntent);
            }
        }

        NotificationManagerCompat nm = NotificationManagerCompat.from(context);
        try {
            nm.notify(notifId, builder.build());
        } catch (SecurityException se) {
            // POST_NOTIFICATIONS not granted
        }
    }

    public static void displayNotification(
        Context context,
        int notifId,
        String title,
        String body,
        String type,
        String subType,
        String targetId,
        JSONArray actionsArray,
        String phone,
        String customerName,
        int repeatHours
    ) {
        displayNotification(context, notifId, title, body, type, subType, targetId, actionsArray, phone, customerName, repeatHours, false);
    }

    public static void displayNotification(
        Context context,
        int notifId,
        String title,
        String body,
        String type,
        String subType,
        String targetId,
        JSONArray actionsArray
    ) {
        displayNotification(context, notifId, title, body, type, subType, targetId, actionsArray, "", "", 4, false);
    }

    @PluginMethod
    public void showWithActions(PluginCall call) {
        int notifId = call.getInt("id", (int) (System.currentTimeMillis() % 1000000));
        String title = call.getString("title", "");
        String body = call.getString("body", "");
        JSObject extra = call.getObject("extra", new JSObject());
        String type = extra.getString("type", "system");
        String subType = extra.getString("subType", "");
        String targetId = extra.getString("targetId", extra.getString("id", ""));
        String phone = extra.getString("phone", "");
        String customerName = extra.getString("customerName", "");
        int repeatHours = extra.getInteger("repeatHours", 4);
        boolean silent = extra.optBoolean("silent", call.getBoolean("silent", false));
        JSArray actions = call.getArray("actions", new JSArray());

        displayNotification(
            getContext(),
            notifId,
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

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("id", notifId);
        call.resolve(ret);
    }

    @PluginMethod
    public void scheduleWithActions(PluginCall call) {
        JSArray notifications = call.getArray("notifications");
        if (notifications == null) {
            call.resolve(new JSObject().put("scheduled", 0));
            return;
        }

        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
        JSONObject storedMap;
        try {
            storedMap = new JSONObject(prefs.getString(KEY_SCHEDULED_MAP, "{}"));
        } catch (Exception e) {
            storedMap = new JSONObject();
        }

        int count = 0;
        long now = System.currentTimeMillis();
        long earliestTriggerAt = Long.MAX_VALUE;
        for (int i = 0; i < notifications.length(); i++) {
            JSONObject item = notifications.optJSONObject(i);
            if (item == null) continue;
            int id = item.optInt("id", (int) ((now + i) % 1000000));
            long triggerAt = item.optLong("at", 0L);
            if (triggerAt <= now) continue;

            try {
                storedMap.put(String.valueOf(id), item);
                scheduleAlarmForItem(context, id, triggerAt, item);
                if (triggerAt < earliestTriggerAt) {
                    earliestTriggerAt = triggerAt;
                }
                count++;
            } catch (Exception ignored) {}
        }

        prefs.edit().putString(KEY_SCHEDULED_MAP, storedMap.toString()).commit();
        NotificationCheckJobService.schedulePeriodic(context);
        if (earliestTriggerAt < Long.MAX_VALUE) {
            NotificationCheckJobService.scheduleWindow(context, earliestTriggerAt);
        }
        call.resolve(new JSObject().put("scheduled", count));
    }

    public static void scheduleAlarmForItem(Context context, int id, long triggerAt, JSONObject item) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent intent = new Intent(context, NotificationPublishReceiver.class);
        intent.setAction(NotificationPublishReceiver.ACTION_PUBLISH_ALARM);
        intent.putExtra("id", id);
        intent.putExtra("payload", item.toString());

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pi = PendingIntent.getBroadcast(context, id, intent, flags);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
        } else {
            am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
        }
    }

    public static void cancelAlarmsByTarget(Context context, String targetId) {
        if (targetId == null || targetId.isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
        try {
            JSONObject storedMap = new JSONObject(prefs.getString(KEY_SCHEDULED_MAP, "{}"));
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            int flags = PendingIntent.FLAG_NO_CREATE;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            Iterator<String> keys = storedMap.keys();
            JSONArray keysToRemove = new JSONArray();
            while (keys.hasNext()) {
                String k = keys.next();
                JSONObject obj = storedMap.optJSONObject(k);
                if (obj == null) continue;
                JSONObject extra = obj.optJSONObject("extra");
                String itemTarget = extra != null ? extra.optString("targetId", extra.optString("id", "")) : "";
                if (targetId.equals(itemTarget)) {
                    keysToRemove.put(k);
                    try {
                        int id = Integer.parseInt(k);
                        if (am != null) {
                            Intent intent = new Intent(context, NotificationPublishReceiver.class);
                            intent.setAction(NotificationPublishReceiver.ACTION_PUBLISH_ALARM);
                            PendingIntent pi = PendingIntent.getBroadcast(context, id, intent, flags);
                            if (pi != null) am.cancel(pi);
                        }
                        NotificationManagerCompat.from(context).cancel(id);
                    } catch (NumberFormatException ignored) {}
                }
            }
            for (int i = 0; i < keysToRemove.length(); i++) {
                storedMap.remove(keysToRemove.optString(i));
            }
            prefs.edit().putString(KEY_SCHEDULED_MAP, storedMap.toString()).commit();
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void cancelByTarget(PluginCall call) {
        String targetId = call.getString("targetId", "");
        cancelAlarmsByTarget(getContext(), targetId);
        call.resolve();
    }

    @PluginMethod
    public void cancelAllScheduled(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
        try {
            JSONObject storedMap = new JSONObject(prefs.getString(KEY_SCHEDULED_MAP, "{}"));
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            int flags = PendingIntent.FLAG_NO_CREATE;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            Iterator<String> keys = storedMap.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                try {
                    int id = Integer.parseInt(k);
                    if (am != null) {
                        Intent intent = new Intent(context, NotificationPublishReceiver.class);
                        intent.setAction(NotificationPublishReceiver.ACTION_PUBLISH_ALARM);
                        PendingIntent pi = PendingIntent.getBroadcast(context, id, intent, flags);
                        if (pi != null) am.cancel(pi);
                    }
                } catch (Exception ignored) {}
            }
        } catch (Exception ignored) {}
        prefs.edit().putString(KEY_SCHEDULED_MAP, "{}").commit();
        call.resolve();
    }

    @PluginMethod
    public void syncAlertScheduleSnapshot(PluginCall call) {
        Context context = getContext();
        JSObject snapshot = call.getObject("snapshot", null);
        JSObject externalLastFired = call.getObject("externalLastFired", null);
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit();
            if (snapshot != null) {
                editor.putString(KEY_ALERT_SNAPSHOT, snapshot.toString());
            }
            if (externalLastFired != null) {
                JSONObject existingExt;
                try {
                    existingExt = new JSONObject(prefs.getString(KEY_EXT_LAST_FIRED, "{}"));
                } catch (Exception e) {
                    existingExt = new JSONObject();
                }
                Iterator<String> extKeys = externalLastFired.keys();
                while (extKeys.hasNext()) {
                    String k = extKeys.next();
                    long jsTs = externalLastFired.optLong(k, 0L);
                    long nativeTs = existingExt.optLong(k, 0L);
                    if (jsTs > nativeTs) {
                        existingExt.put(k, jsTs);
                    }
                }
                editor.putString(KEY_EXT_LAST_FIRED, existingExt.toString());
            }
            editor.commit();
            NotificationCheckJobService.schedulePeriodic(context);
            long earliest = findEarliestScheduledTrigger(prefs);
            if (earliest > System.currentTimeMillis() && earliest < Long.MAX_VALUE) {
                NotificationCheckJobService.scheduleWindow(context, earliest);
            }
        } catch (Exception ignored) {}
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void consumeFiredBackgroundNotifications(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
        String extRaw = prefs.getString(KEY_EXT_LAST_FIRED, "{}");
        String alertsRaw = prefs.getString(KEY_FIRED_ALERTS, "[]");
        prefs.edit().putString(KEY_FIRED_ALERTS, "[]").commit();

        JSObject ret = new JSObject();
        try {
            ret.put("extLastFired", new JSObject(extRaw));
        } catch (Exception e) {
            ret.put("extLastFired", new JSObject());
        }
        try {
            ret.put("firedAlerts", new JSArray(alertsRaw));
        } catch (Exception e) {
            ret.put("firedAlerts", new JSArray());
        }
        call.resolve(ret);
    }

    private static long findEarliestScheduledTrigger(SharedPreferences prefs) {
        long earliest = Long.MAX_VALUE;
        long now = System.currentTimeMillis();
        try {
            JSONObject storedMap = new JSONObject(prefs.getString(KEY_SCHEDULED_MAP, "{}"));
            Iterator<String> keys = storedMap.keys();
            while (keys.hasNext()) {
                JSONObject item = storedMap.optJSONObject(keys.next());
                if (item == null) continue;
                long at = item.optLong("at", 0L);
                if (at > now && at < earliest) {
                    earliest = at;
                }
            }
        } catch (Exception ignored) {}
        return earliest;
    }

    public static String computeAlertKey(String type, String subType, String targetId) {
        String safeTarget = targetId != null ? targetId : "";
        if ("order".equals(type)) {
            return "order_" + safeTarget;
        }
        if ("note".equals(type)) {
            return "note_" + safeTarget + "_reminder";
        }
        if ("inventory".equals(type)) {
            return "inventory_" + safeTarget + "_low_stock";
        }
        String safeType = (type != null && !type.isEmpty()) ? type : "system";
        return safeType + "_" + safeTarget;
    }

    public static synchronized void recordFiredAlert(
        Context context,
        String alertKey,
        int notifId,
        String type,
        String subType,
        String targetId,
        String title,
        String body,
        long firedAt
    ) {
        if (context == null || alertKey == null || alertKey.isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
            JSONObject extMap = new JSONObject(prefs.getString(KEY_EXT_LAST_FIRED, "{}"));
            extMap.put(alertKey, firedAt);

            JSONArray firedArr = new JSONArray(prefs.getString(KEY_FIRED_ALERTS, "[]"));
            JSONArray nextArr = new JSONArray();
            for (int i = 0; i < firedArr.length(); i++) {
                JSONObject prev = firedArr.optJSONObject(i);
                if (prev == null) continue;
                if (alertKey.equals(prev.optString("key", ""))) continue;
                nextArr.put(prev);
            }
            JSONObject entry = new JSONObject();
            entry.put("key", alertKey);
            entry.put("notifId", notifId);
            entry.put("type", type != null ? type : "system");
            entry.put("subType", subType != null ? subType : "reminder");
            entry.put("targetId", targetId != null ? targetId : "");
            entry.put("title", title != null ? title : "");
            entry.put("body", body != null ? body : "");
            entry.put("firedAt", firedAt);
            nextArr.put(entry);

            // Bound to last 100 fired items
            if (nextArr.length() > 100) {
                JSONArray trimmed = new JSONArray();
                for (int i = nextArr.length() - 100; i < nextArr.length(); i++) {
                    trimmed.put(nextArr.optJSONObject(i));
                }
                nextArr = trimmed;
            }

            prefs.edit()
                .putString(KEY_EXT_LAST_FIRED, extMap.toString())
                .putString(KEY_FIRED_ALERTS, nextArr.toString())
                .commit();
        } catch (Exception ignored) {}
    }

    public static boolean isTargetSuppressedInSnapshot(Context context, String type, String subType, String targetId) {
        if (context == null || targetId == null || targetId.isEmpty()) return false;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
            String snapRaw = prefs.getString(KEY_ALERT_SNAPSHOT, "");
            if (snapRaw == null || snapRaw.isEmpty()) return false;

            JSONObject snap = new JSONObject(snapRaw);
            JSONObject topCfg = snap.optJSONObject("config");
            if (topCfg != null && !topCfg.optBoolean("enabled", true)) {
                return true;
            }
            long now = System.currentTimeMillis();
            JSONObject snoozeMap = snap.optJSONObject("snoozeMap");
            if (snoozeMap != null) {
                long until = snoozeMap.optLong(type + "_" + targetId, 0L);
                if (until > now) return true;
            }
            JSONObject readSubKeys = snap.optJSONObject("readSubKeys");
            if ("order".equals(type) && readSubKeys != null && readSubKeys.length() > 0) {
                String st = subType == null ? "" : subType;
                if ("late".equals(st)) {
                    if (readSubKeys.optBoolean("order_" + targetId + "_late", false)) return true;
                } else if ("urgent".equals(st)) {
                    if (readSubKeys.optBoolean("order_" + targetId + "_urgent", false)
                        || readSubKeys.optBoolean("order_" + targetId + "_late", false)) return true;
                } else {
                    if (readSubKeys.optBoolean("order_" + targetId + "_reminder", false)
                        || readSubKeys.optBoolean("order_" + targetId + "_urgent", false)
                        || readSubKeys.optBoolean("order_" + targetId + "_late", false)) return true;
                }
            } else {
                JSONObject readKeys = snap.optJSONObject("readKeys");
                String alertKey = computeAlertKey(type, subType, targetId);
                if (readKeys != null && readKeys.optBoolean(alertKey, false)) {
                    return true;
                }
            }

            if ("order".equals(type)) {
                JSONArray orders = snap.optJSONArray("orders");
                if (orders != null) {
                    for (int i = 0; i < orders.length(); i++) {
                        JSONObject o = orders.optJSONObject(i);
                        if (o != null && targetId.equals(o.optString("id", ""))) {
                            if (o.optBoolean("isDeleted", false)) return true;
                            String st = o.optString("status", "");
                            if ("تم التسليم".equals(st) || "مكتمل".equals(st) || "completed".equalsIgnoreCase(st) || "delivered".equalsIgnoreCase(st)) {
                                return true;
                            }
                            return false;
                        }
                    }
                    // Order no longer active in snapshot -> suppressed
                    return true;
                }
            } else if ("note".equals(type)) {
                JSONArray notes = snap.optJSONArray("notes");
                if (notes != null) {
                    for (int i = 0; i < notes.length(); i++) {
                        JSONObject n = notes.optJSONObject(i);
                        if (n != null && targetId.equals(n.optString("id", ""))) {
                            String rem = n.optString("reminderDate", "");
                            return n.optBoolean("isDeleted", false) || rem.isEmpty();
                        }
                    }
                    return true;
                }
            } else if ("inventory".equals(type)) {
                JSONObject cfg = snap.optJSONObject("config");
                if (cfg != null && !cfg.optBoolean("lowStockAlerts", true)) {
                    return true;
                }
                JSONArray inv = snap.optJSONArray("inventory");
                if (inv != null) {
                    for (int i = 0; i < inv.length(); i++) {
                        JSONObject item = inv.optJSONObject(i);
                        if (item != null && targetId.equals(item.optString("id", ""))) {
                            if (item.optBoolean("isDeleted", false) || item.optBoolean("isDisabled", false) || item.optBoolean("isService", false)) {
                                return true;
                            }
                            int avail = item.optInt("availableCount", 0);
                            int minLevel = cfg != null ? Math.max(1, cfg.optInt("lowStockThreshold", 5)) : item.optInt("minStockLevel", 5);
                            return avail > minLevel;
                        }
                    }
                    return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    public static synchronized void applyActionToNativeSnapshot(
        Context context,
        String actionId,
        String type,
        String targetId,
        int repeatHours
    ) {
        if (context == null || actionId == null || targetId == null || targetId.isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
            String snapRaw = prefs.getString(KEY_ALERT_SNAPSHOT, "");
            if (snapRaw == null || snapRaw.isEmpty()) return;

            JSONObject snap = new JSONObject(snapRaw);
            long now = System.currentTimeMillis();
            if ("snooze_note".equals(actionId) || "snooze_inventory".equals(actionId) || "postpone_order".equals(actionId)) {
                JSONObject snoozeMap = snap.optJSONObject("snoozeMap");
                if (snoozeMap == null) snoozeMap = new JSONObject();
                long delayMs = "postpone_order".equals(actionId)
                    ? 48L * 3600L * 1000L
                    : ("snooze_note".equals(actionId) ? 3600L * 1000L : Math.max(1, repeatHours) * 3600L * 1000L);
                snoozeMap.put(type + "_" + targetId, now + delayMs);
                snap.put("snoozeMap", snoozeMap);
            } else if ("mark_read".equals(actionId) || "complete_order".equals(actionId) || "done_note".equals(actionId) || "disable_item".equals(actionId)) {
                JSONObject readKeys = snap.optJSONObject("readKeys");
                if (readKeys == null) readKeys = new JSONObject();
                readKeys.put(computeAlertKey(type, "", targetId), true);
                snap.put("readKeys", readKeys);
            }
            prefs.edit().putString(KEY_ALERT_SNAPSHOT, snap.toString()).commit();
        } catch (Exception ignored) {}
    }

    public static synchronized void scheduleNextRepeatIfClosed(Context context, JSONObject item, long firedAt) {
        if (context == null || item == null) return;
        try {
            JSONObject extra = item.optJSONObject("extra");
            if (extra == null) return;
            String type = extra.optString("type", "");
            if (!"order".equals(type) && !"note".equals(type) && !"inventory".equals(type)) return;
            String subType = extra.optString("subType", "");
            String targetId = extra.optString("targetId", extra.optString("id", ""));
            if (targetId.isEmpty() || isTargetSuppressedInSnapshot(context, type, subType, targetId)) {
                return;
            }

            String alertKey = computeAlertKey(type, subType, targetId);
            int repeatHours = Math.max(1, Math.min(48, extra.optInt("repeatHours", 4)));
            long nextAt = firedAt + (long) repeatHours * 3600L * 1000L;

            SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
            JSONObject storedMap = new JSONObject(prefs.getString(KEY_SCHEDULED_MAP, "{}"));

            // Check if a future alarm already exists for this same alertKey
            long now = System.currentTimeMillis();
            Iterator<String> keys = storedMap.keys();
            while (keys.hasNext()) {
                JSONObject existing = storedMap.optJSONObject(keys.next());
                if (existing == null) continue;
                long existingAt = existing.optLong("at", 0L);
                if (existingAt <= now) continue;
                JSONObject exExtra = existing.optJSONObject("extra");
                if (exExtra == null) continue;
                String exKey = computeAlertKey(
                    exExtra.optString("type", ""),
                    exExtra.optString("subType", ""),
                    exExtra.optString("targetId", exExtra.optString("id", ""))
                );
                if (alertKey.equals(exKey)) {
                    NotificationCheckJobService.scheduleWindow(context, existingAt);
                    return;
                }
            }

            // No remaining future alarm in the 50-slot batch -> auto-extend repeat chain seamlessly
            int newId = 100000 + Math.abs((alertKey + "_" + nextAt).hashCode()) % 800000;
            JSONObject nextItem = new JSONObject(item.toString());
            nextItem.put("id", newId);
            nextItem.put("at", nextAt);
            String origTitle = item.optString("title", "تنبيه");
            if (!origTitle.contains("تذكير متكرر")) {
                nextItem.put("title", "🔔 تذكير متكرر (كل " + repeatHours + "س): " + origTitle);
            }
            storedMap.put(String.valueOf(newId), nextItem);
            prefs.edit().putString(KEY_SCHEDULED_MAP, storedMap.toString()).commit();
            scheduleAlarmForItem(context, newId, nextAt, nextItem);
            NotificationCheckJobService.scheduleWindow(context, nextAt);
        } catch (Exception ignored) {}
    }

    private static JSONArray buildActionsForType(String type) {
        JSONArray actions = new JSONArray();
        try {
            if ("order".equals(type)) {
                actions.put(new JSONObject().put("id", "complete_order").put("title", "✅ تم التسليم"));
                actions.put(new JSONObject().put("id", "postpone_order").put("title", "📅 تأجيل يومين"));
            } else if ("note".equals(type)) {
                actions.put(new JSONObject().put("id", "done_note").put("title", "✅ تم الإنجاز"));
                actions.put(new JSONObject().put("id", "snooze_note").put("title", "⏰ تأجيل ساعة"));
            } else if ("inventory".equals(type)) {
                actions.put(new JSONObject().put("id", "snooze_inventory").put("title", "⏰ تأجيل لاحقاً"));
                actions.put(new JSONObject().put("id", "disable_item").put("title", "🔕 إيقاف التنبيه"));
            }
            actions.put(new JSONObject().put("id", "mark_read").put("title", "👁 تم القراءة"));
        } catch (Exception ignored) {}
        return actions;
    }

    private static long parseLocalYmdAtTimeMs(String dateStr, int hour, int minute) {
        if (dateStr == null) return -1L;
        String clean = dateStr.trim();
        if (clean.length() >= 10) {
            clean = clean.substring(0, 10);
        }
        String[] parts = clean.split("-");
        if (parts.length != 3) return -1L;
        try {
            int y = Integer.parseInt(parts[0]);
            int m = Integer.parseInt(parts[1]) - 1;
            int d = Integer.parseInt(parts[2]);
            Calendar cal = Calendar.getInstance();
            cal.set(y, m, d, hour, minute, 0);
            cal.set(Calendar.MILLISECOND, 0);
            return cal.getTimeInMillis();
        } catch (Exception e) {
            return -1L;
        }
    }

    private static long parseOrderDeliveryMs(String dateStr, String apptTime, int targetHour, int targetMinute, int[] outHourMin) {
        int h = targetHour;
        int m = targetMinute;
        boolean hasSpecific = false;
        if (apptTime != null && apptTime.contains(":")) {
            String[] p = apptTime.trim().split(":");
            if (p.length >= 2) {
                try {
                    h = Integer.parseInt(p[0].trim());
                    m = Integer.parseInt(p[1].trim());
                    hasSpecific = true;
                } catch (Exception ignored) {}
            }
        }
        outHourMin[0] = hasSpecific ? 1 : 0;
        return parseLocalYmdAtTimeMs(dateStr, h, m);
    }

    private static long parseIsoDateTimeMs(String raw) {
        if (raw == null || raw.trim().isEmpty()) return -1L;
        String clean = raw.trim();
        if (clean.matches("^\\d{4}-\\d{2}-\\d{2}$")) {
            return -1L;
        }
        String[] patterns = new String[]{
            "yyyy-MM-dd'T'HH:mm:ss.SSSX",
            "yyyy-MM-dd'T'HH:mm:ssX",
            "yyyy-MM-dd'T'HH:mm:ss.SSS",
            "yyyy-MM-dd'T'HH:mm:ss",
            "yyyy-MM-dd'T'HH:mm"
        };
        for (String p : patterns) {
            try {
                SimpleDateFormat sdf = new SimpleDateFormat(p, Locale.US);
                if (!p.endsWith("X")) {
                    sdf.setTimeZone(TimeZone.getDefault());
                }
                Date d = sdf.parse(clean);
                if (d != null) return d.getTime();
            } catch (Exception ignored) {}
        }
        return -1L;
    }

    public static synchronized void evaluateAndPublishDueSnapshotAlerts(Context context) {
        if (context == null || isAppInForeground()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_SCHEDULED, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();

        // Step 1: Catch up any overdue items inside KEY_SCHEDULED_MAP that AlarmManager missed or delayed under Doze
        try {
            JSONObject storedMap = new JSONObject(prefs.getString(KEY_SCHEDULED_MAP, "{}"));
            JSONObject extMap = new JSONObject(prefs.getString(KEY_EXT_LAST_FIRED, "{}"));
            JSONArray expiredKeys = new JSONArray();
            long nextEarliest = Long.MAX_VALUE;
            Iterator<String> keys = storedMap.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                JSONObject item = storedMap.optJSONObject(k);
                if (item == null) continue;
                long at = item.optLong("at", 0L);
                if (at <= now) {
                    expiredKeys.put(k);
                    if (at > 0L && (now - at) <= 12L * 3600L * 1000L) {
                        JSONObject extra = item.optJSONObject("extra");
                        String type = extra != null ? extra.optString("type", "system") : "system";
                        String subType = extra != null ? extra.optString("subType", "") : "";
                        String targetId = extra != null ? extra.optString("targetId", extra.optString("id", "")) : "";
                        String alertKey = computeAlertKey(type, subType, targetId);
                        long lastExt = extMap.optLong(alertKey, 0L);

                        if (!isTargetSuppressedInSnapshot(context, type, subType, targetId) && lastExt < at - 30_000L) {
                            int fallbackId = 0;
                            try { fallbackId = Integer.parseInt(k); } catch (NumberFormatException ignored) {}
                            int id = item.optInt("id", fallbackId);
                            String title = item.optString("title", "أندرو");
                            String body = item.optString("body", "");
                            String phone = extra != null ? extra.optString("phone", "") : "";
                            String customerName = extra != null ? extra.optString("customerName", "") : "";
                            int repeatHours = extra != null ? extra.optInt("repeatHours", 4) : 4;
                            boolean silent = (extra != null && extra.optBoolean("silent", false)) || item.optBoolean("silent", false);
                            JSONArray actions = item.optJSONArray("actions");

                            displayNotification(context, id, title, body, type, subType, targetId, actions, phone, customerName, repeatHours, silent);
                            recordFiredAlert(context, alertKey, id, type, subType, targetId, title, body, now);
                            extMap.put(alertKey, now);
                            scheduleNextRepeatIfClosed(context, item, now);
                        }
                    }
                } else if (at < nextEarliest) {
                    nextEarliest = at;
                }
            }
            if (expiredKeys.length() > 0) {
                JSONObject latestMap = new JSONObject(prefs.getString(KEY_SCHEDULED_MAP, "{}"));
                for (int i = 0; i < expiredKeys.length(); i++) {
                    latestMap.remove(expiredKeys.optString(i));
                }
                prefs.edit().putString(KEY_SCHEDULED_MAP, latestMap.toString()).commit();
            }
            if (nextEarliest < Long.MAX_VALUE) {
                NotificationCheckJobService.scheduleWindow(context, nextEarliest);
            }
        } catch (Exception ignored) {}

        // Step 2: Evaluate snapshot directly for due alerts that may not be covered by active alarms (e.g., past 50-slot limit or exact window start)
        try {
            String snapRaw = prefs.getString(KEY_ALERT_SNAPSHOT, "");
            if (snapRaw == null || snapRaw.isEmpty()) return;
            JSONObject snap = new JSONObject(snapRaw);
            JSONObject cfg = snap.optJSONObject("config");
            if (cfg == null || !cfg.optBoolean("enabled", true)) return;

            int targetHour = cfg.optInt("notificationHour", 9);
            int targetMinute = cfg.optInt("notificationMinute", 0);
            int daysOffset = Math.max(0, cfg.optInt("orderLeadDays", 3));
            boolean lowStockAlerts = cfg.optBoolean("lowStockAlerts", true);
            int lowStockThreshold = cfg.optInt("lowStockThreshold", 5);
            int repeatHours = Math.max(1, Math.min(48, cfg.optInt("repeatIntervalHours", 4)));
            boolean silent = cfg.optBoolean("silent", false);
            long repeatMs = (long) repeatHours * 3600L * 1000L;

            Calendar nowCal = Calendar.getInstance();
            nowCal.setTimeInMillis(now);
            Calendar dailyCal = Calendar.getInstance();
            dailyCal.setTimeInMillis(now);
            dailyCal.set(Calendar.HOUR_OF_DAY, targetHour);
            dailyCal.set(Calendar.MINUTE, targetMinute);
            dailyCal.set(Calendar.SECOND, 0);
            dailyCal.set(Calendar.MILLISECOND, 0);
            boolean duringDailyWindow = now >= dailyCal.getTimeInMillis();

            JSONObject snoozeMap = snap.optJSONObject("snoozeMap");
            JSONObject readKeys = snap.optJSONObject("readKeys");
            JSONObject readSubKeys = snap.optJSONObject("readSubKeys");
            JSONObject extMap = new JSONObject(prefs.getString(KEY_EXT_LAST_FIRED, "{}"));
            JSONObject storedMap = new JSONObject(prefs.getString(KEY_SCHEDULED_MAP, "{}"));

            // Collect which alertKeys already have an imminent alarm scheduled within 2 minutes so we let AlarmManager fire exact minute
            java.util.HashSet<String> imminentKeys = new java.util.HashSet<>();
            Iterator<String> sKeys = storedMap.keys();
            while (sKeys.hasNext()) {
                JSONObject sItem = storedMap.optJSONObject(sKeys.next());
                if (sItem == null) continue;
                long at = sItem.optLong("at", 0L);
                if (at > now && (at - now) <= 120_000L) {
                    JSONObject ex = sItem.optJSONObject("extra");
                    if (ex != null) {
                        imminentKeys.add(computeAlertKey(ex.optString("type", ""), ex.optString("subType", ""), ex.optString("targetId", ex.optString("id", ""))));
                    }
                }
            }

            // 1. Orders
            JSONArray orders = snap.optJSONArray("orders");
            if (orders != null) {
                for (int i = 0; i < orders.length(); i++) {
                    JSONObject order = orders.optJSONObject(i);
                    if (order == null || order.optBoolean("isDeleted", false)) continue;
                    String oid = order.optString("id", "");
                    if (oid.isEmpty()) continue;
                    String status = order.optString("status", "");
                    if ("تم التسليم".equals(status) || "مكتمل".equals(status) || "completed".equalsIgnoreCase(status) || "delivered".equalsIgnoreCase(status)) {
                        continue;
                    }
                    if (snoozeMap != null && snoozeMap.optLong("order_" + oid, 0L) > now) continue;
                    String alertKey = computeAlertKey("order", "", oid);
                    if (imminentKeys.contains(alertKey)) continue;

                    int[] specificFlag = new int[]{0};
                    long deliveryMs = parseOrderDeliveryMs(order.optString("deliveryDate", ""), order.optString("appointmentTime", ""), targetHour, targetMinute, specificFlag);
                    if (deliveryMs <= 0L) continue;

                    Calendar leadCal = Calendar.getInstance();
                    leadCal.setTimeInMillis(deliveryMs);
                    leadCal.add(Calendar.DAY_OF_MONTH, -daysOffset);
                    boolean isLate = deliveryMs < now;
                    boolean isUrgent = order.optBoolean("isUrgent", false);
                    if (!isLate && now < leadCal.getTimeInMillis()) continue;

                    String subType = isLate ? "late" : (isUrgent ? "urgent" : "reminder");
                    if (readSubKeys != null && readSubKeys.length() > 0) {
                        if ("late".equals(subType)) {
                            if (readSubKeys.optBoolean("order_" + oid + "_late", false)) continue;
                        } else if ("urgent".equals(subType)) {
                            if (readSubKeys.optBoolean("order_" + oid + "_urgent", false)
                                || readSubKeys.optBoolean("order_" + oid + "_late", false)) continue;
                        } else {
                            if (readSubKeys.optBoolean("order_" + oid + "_reminder", false)
                                || readSubKeys.optBoolean("order_" + oid + "_urgent", false)
                                || readSubKeys.optBoolean("order_" + oid + "_late", false)) continue;
                        }
                    } else if (readKeys != null && readKeys.optBoolean(alertKey, false)) {
                        continue;
                    }

                    long lastExt = extMap.optLong(alertKey, 0L);
                    if (lastExt > 0L && (now - lastExt) < repeatMs) continue;

                    int diffDays = (int) Math.max(1L, (long) Math.ceil(Math.abs(deliveryMs - now) / 86400000.0));
                    String cust = order.optString("customerName", "");
                    String phone = order.optString("phone", "");
                    boolean isRepeat = lastExt > 0L;
                    String baseMsg = isLate
                        ? "تنبيه هام: تأخر تسليم طلب العميل \"" + cust + "\" بمقدار " + diffDays + " يوم عن الموعد المحدد."
                        : "تذكير: طلب العميل \"" + cust + "\" متبقي على موعد تسليمه " + diffDays + " أيام فقط.";
                    String title = isRepeat
                        ? (isLate ? "⚠️ تذكير متكرر: طلب متأخر عن التسليم" : (isUrgent ? "🚨 تذكير متكرر: طلب مستعجل وهام" : "📦 تذكير متكرر: اقتراب موعد التسليم"))
                        : (isLate ? "⚠️ تنبيه: تأخر موعد التسليم" : (isUrgent ? "🚨 طلب مستعجل وهام" : "📦 اقتراب موعد التسليم"));
                    String body = isRepeat ? (baseMsg + " (تذكير كل " + repeatHours + " س)") : baseMsg;
                    int notifId = 200000 + Math.abs(alertKey.hashCode()) % 700000;
                    JSONArray actions = buildActionsForType("order");

                    displayNotification(context, notifId, title, body, "order", subType, oid, actions, phone, cust, repeatHours, silent);
                    recordFiredAlert(context, alertKey, notifId, "order", subType, oid, title, body, now);
                    extMap.put(alertKey, now);
                }
            }

            // 2. Notes
            JSONArray notes = snap.optJSONArray("notes");
            if (notes != null) {
                for (int i = 0; i < notes.length(); i++) {
                    JSONObject note = notes.optJSONObject(i);
                    if (note == null || note.optBoolean("isDeleted", false)) continue;
                    String nid = note.optString("id", "");
                    String remRaw = note.optString("reminderDate", "").trim();
                    if (nid.isEmpty() || remRaw.isEmpty()) continue;
                    if (snoozeMap != null && snoozeMap.optLong("note_" + nid, 0L) > now) continue;
                    String alertKey = computeAlertKey("note", "reminder", nid);
                    if (readKeys != null && readKeys.optBoolean(alertKey, false)) continue;
                    if (imminentKeys.contains(alertKey)) continue;

                    boolean isDateOnly = remRaw.matches("^\\d{4}-\\d{2}-\\d{2}$");
                    long remMs = isDateOnly
                        ? parseLocalYmdAtTimeMs(remRaw, targetHour, targetMinute)
                        : parseIsoDateTimeMs(remRaw);
                    if (remMs <= 0L || now < remMs) continue;

                    long lastExt = extMap.optLong(alertKey, 0L);
                    if (lastExt > 0L && (now - lastExt) < repeatMs) continue;

                    boolean isRepeat = lastExt > 0L;
                    String noteTitle = note.optString("title", "بدون عنوان");
                    String title = isRepeat ? "🔔 تذكير متكرر بالملاحظة" : "🔔 تذكير هام بالملاحظة";
                    String body = isRepeat
                        ? "تذكير متكرر (كل " + repeatHours + " س): الملاحظة \"" + noteTitle + "\" بانتظار إنجازك."
                        : "تذكير: حان وقت الملاحظة \"" + noteTitle + "\". يرجى الاطلاع واتخاذ الإجراء اللازم.";
                    int notifId = 200000 + Math.abs(alertKey.hashCode()) % 700000;
                    JSONArray actions = buildActionsForType("note");

                    displayNotification(context, notifId, title, body, "note", "reminder", nid, actions, "", "", repeatHours, silent);
                    recordFiredAlert(context, alertKey, notifId, "note", "reminder", nid, title, body, now);
                    extMap.put(alertKey, now);
                }
            }

            // 3. Inventory Low Stock (first daily alert honors start hour/minute; ongoing repeats follow repeatIntervalHours)
            if (lowStockAlerts) {
                JSONArray inv = snap.optJSONArray("inventory");
                if (inv != null) {
                    for (int i = 0; i < inv.length(); i++) {
                        JSONObject item = inv.optJSONObject(i);
                        if (item == null || item.optBoolean("isDeleted", false) || item.optBoolean("isDisabled", false) || item.optBoolean("isService", false)) continue;
                        String iid = item.optString("id", "");
                        if (iid.isEmpty()) continue;
                        if (snoozeMap != null && snoozeMap.optLong("inventory_" + iid, 0L) > now) continue;
                        String alertKey = computeAlertKey("inventory", "low_stock", iid);
                        if (readKeys != null && readKeys.optBoolean(alertKey, false)) continue;
                        if (imminentKeys.contains(alertKey)) continue;

                        int avail = item.optInt("availableCount", 0);
                        int minLevel = Math.max(1, lowStockThreshold);
                        if (avail > minLevel) continue;

                        long lastExt = extMap.optLong(alertKey, 0L);
                        if (!duringDailyWindow && lastExt <= 0L) continue;
                        if (lastExt > 0L && (now - lastExt) < repeatMs) continue;

                        boolean isRepeat = lastExt > 0L;
                        String itemName = item.optString("name", "");
                        String title = isRepeat
                            ? "📉 تذكير متكرر: انخفاض مخزون " + itemName
                            : "📉 تنبيه: انخفاض مخزون " + itemName;
                        String body = isRepeat
                            ? "تذكير متكرر (كل " + repeatHours + " س): الكمية المتوفرة (" + avail + " قطع) لا تزال دون الحد الأدنى (" + minLevel + ")."
                            : "تنبيه هام: الكمية المتوفرة (" + avail + " قطع) أقل من أو تساوي المنسوب الحرج المحدد (" + minLevel + ").";
                        int notifId = 200000 + Math.abs(alertKey.hashCode()) % 700000;
                        JSONArray actions = buildActionsForType("inventory");

                        displayNotification(context, notifId, title, body, "inventory", "low_stock", iid, actions, "", "", repeatHours, silent);
                        recordFiredAlert(context, alertKey, notifId, "inventory", "low_stock", iid, title, body, now);
                        extMap.put(alertKey, now);
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void consumePendingActions(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_ACTIONS, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_PENDING_ACTIONS, "[]");
        prefs.edit().putString(KEY_PENDING_ACTIONS, "[]").commit();
        JSObject ret = new JSObject();
        try {
            ret.put("actions", new JSArray(raw));
        } catch (Exception e) {
            ret.put("actions", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void configureBackgroundSync(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        String syncFrequency = call.getString("syncFrequency", "realtime");
        boolean wifiOnlySync = call.getBoolean("wifiOnlySync", false);
        boolean isConnected = call.getBoolean("isConnected", false);
        boolean showProgressNotif = call.getBoolean("showSyncProgressNotification", true);
        Double lastAutoSyncVal = call.getDouble("lastAutoSync", 0.0);
        long incomingLastSync = lastAutoSyncVal != null ? lastAutoSyncVal.longValue() : 0L;
        JSObject creds = call.getObject("credentials", null);

        try {
            JSONObject existingCreds = null;
            String existingCredsRaw = prefs.getString("credentials_json", null);
            if (existingCredsRaw != null && !existingCredsRaw.trim().isEmpty()) {
                try {
                    existingCreds = new JSONObject(existingCredsRaw);
                } catch (Exception ignored) {}
            }

            JSONObject mergedCreds = existingCreds != null ? new JSONObject(existingCreds.toString()) : new JSONObject();
            if (creds != null) {
                String inAccess = creds.optString("accessToken", "");
                long inExpires = creds.optLong("expiresAt", 0L);
                String oldAccess = mergedCreds.optString("accessToken", "");
                long oldExpires = mergedCreds.optLong("expiresAt", 0L);
                if (!inAccess.isEmpty() && (oldAccess.isEmpty() || inExpires >= oldExpires)) {
                    mergedCreds.put("accessToken", inAccess);
                    if (inExpires > 0L) mergedCreds.put("expiresAt", inExpires);
                }

                String inRefresh = creds.optString("refreshToken", "");
                if (!inRefresh.isEmpty()) mergedCreds.put("refreshToken", inRefresh);

                String inClientId = creds.optString("clientId", "");
                if (!inClientId.isEmpty()) mergedCreds.put("clientId", inClientId);

                String inClientSecret = creds.optString("clientSecret", "");
                if (!inClientSecret.isEmpty()) mergedCreds.put("clientSecret", inClientSecret);

                String inEmail = creds.optString("email", "");
                if (!inEmail.isEmpty()) mergedCreds.put("email", inEmail);

                String inProxyUrl = creds.optString("proxyUrl", "");
                if (!inProxyUrl.isEmpty()) mergedCreds.put("proxyUrl", inProxyUrl);

                JSONArray inProxyUrls = creds.optJSONArray("proxyUrls");
                if (inProxyUrls != null && inProxyUrls.length() > 0) {
                    mergedCreds.put("proxyUrls", inProxyUrls);
                }
            }

            boolean effectiveConnected = isConnected
                || !mergedCreds.optString("refreshToken", "").isEmpty()
                || !mergedCreds.optString("accessToken", "").isEmpty()
                || mergedCreds.optBoolean("permanentlyConnected", false);
            if (effectiveConnected) {
                mergedCreds.put("permanentlyConnected", true);
            }

            JSONObject configJson = new JSONObject();
            configJson.put("syncFrequency", syncFrequency);
            configJson.put("wifiOnlySync", wifiOnlySync);
            configJson.put("isConnected", effectiveConnected);
            configJson.put("showSyncProgressNotification", showProgressNotif);

            SharedPreferences.Editor editor = prefs.edit();
            editor.putString("config_json", configJson.toString());
            if (creds != null || existingCreds != null) {
                editor.putString("credentials_json", mergedCreds.toString());
            }
            isConnected = effectiveConnected;
            long existingLastSync = prefs.getLong("last_native_sync_time", 0L);
            if (incomingLastSync > existingLastSync) {
                editor.putLong("last_native_sync_time", incomingLastSync);
            }
            if (!"realtime".equals(syncFrequency)) {
                editor.putBoolean("pending_upload", false);
                editor.remove("pending_snapshot");
            }
            if ("manual".equals(syncFrequency)) {
                editor.putBoolean("deferred_sync_due", false);
                editor.putBoolean("force_sync_now", false);
                editor.putString("deferred_reason", "");
            }
            if (creds != null && !creds.optString("accessToken", "").isEmpty()) {
                editor.putInt("session_retry_count", 0);
            }
            editor.commit();

            BackgroundCloudSyncService.schedulePeriodicSync(
                context,
                syncFrequency,
                wifiOnlySync,
                isConnected
            );

            boolean shouldRunImmediate =
                prefs.getBoolean("deferred_sync_due", false) ||
                ("realtime".equals(syncFrequency) && prefs.getBoolean("pending_upload", false));
            if (isConnected && !"manual".equals(syncFrequency) && shouldRunImmediate) {
                BackgroundCloudSyncService.scheduleImmediateSync(context, wifiOnlySync);
            }

            JSObject ret = new JSObject();
            ret.put("scheduled", BackgroundCloudSyncService.isPeriodicJobScheduled(context));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed configuring background cloud sync: " + e.getMessage());
        }
    }

    @PluginMethod
    public void checkBackgroundPermissions(PluginCall call) {
        Context context = getContext();
        boolean batteryIgnored = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    batteryIgnored = pm.isIgnoringBatteryOptimizations(context.getPackageName());
                }
            } catch (Exception ignored) {}
        }

        boolean exactAlarmAllowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
                if (am != null) {
                    exactAlarmAllowed = am.canScheduleExactAlarms();
                }
            } catch (Exception ignored) {}
        }

        ensureChannel(context);
        boolean notificationsGranted = NotificationManagerCompat.from(context).areNotificationsEnabled();
        if (notificationsGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    NotificationChannel urgent = nm.getNotificationChannel(CHANNEL_ID);
                    if (urgent != null && urgent.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                        notificationsGranted = false;
                    }
                }
            } catch (Exception ignored) {}
        }
        boolean networkAvailable = BackgroundCloudSyncService.isNetworkAvailable(context);
        boolean wifiConnected = BackgroundCloudSyncService.isUnmeteredWifiAvailable(context);
        boolean periodicJobScheduled = BackgroundCloudSyncService.isPeriodicJobScheduled(context);

        JSObject ret = new JSObject();
        ret.put("batteryOptimizationIgnored", batteryIgnored);
        ret.put("exactAlarmAllowed", exactAlarmAllowed);
        ret.put("notificationsGranted", notificationsGranted);
        ret.put("networkAvailable", networkAvailable);
        ret.put("wifiConnected", wifiConnected);
        ret.put("periodicJobScheduled", periodicJobScheduled);
        call.resolve(ret);
    }

    private boolean areNotificationsFullyEnabled(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    NotificationChannel urgent = nm.getNotificationChannel(CHANNEL_ID);
                    if (urgent != null && urgent.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                        return false;
                    }
                }
            } catch (Exception ignored) {}
        }
        return true;
    }

    private void openNotificationSettings(Context context, PluginCall call, boolean wasRequested) {
        try {
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve(new JSObject().put("granted", false).put("requested", wasRequested).put("opened", true));
        } catch (Exception e) {
            call.resolve(new JSObject().put("granted", false).put("requested", wasRequested).put("opened", false));
        }
    }

    @PermissionCallback
    private void postNotifPermsCallback(PluginCall call) {
        if (call == null) return;
        Context context = getContext();
        ensureChannel(context);
        boolean granted = areNotificationsFullyEnabled(context);
        if (granted) {
            call.resolve(new JSObject().put("granted", true).put("requested", true).put("opened", false));
            return;
        }
        boolean permanentlyDenied = getActivity() != null
            && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && !ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), Manifest.permission.POST_NOTIFICATIONS);
        if (permanentlyDenied) {
            openNotificationSettings(context, call, true);
            return;
        }
        call.resolve(new JSObject().put("granted", false).put("requested", true).put("opened", false));
    }

    @PluginMethod
    public void requestNotificationPermissionNative(PluginCall call) {
        Context context = getContext();
        ensureChannel(context);
        if (areNotificationsFullyEnabled(context)) {
            call.resolve(new JSObject().put("granted", true).put("opened", false));
            return;
        }
        boolean promptOnly = call.getBoolean("promptOnly", false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getActivity() != null
                && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !promptOnly) {
            requestPermissionForAlias("postNotifications", call, "postNotifPermsCallback");
            return;
        }
        openNotificationSettings(context, call, false);
    }

    @PluginMethod
    public void openAppNotificationSettings(PluginCall call) {
        Context context = getContext();
        ensureChannel(context);
        openNotificationSettings(context, call, false);
    }

    @PluginMethod
    public void requestBatteryOptimizationExemption(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.resolve(new JSObject().put("granted", true));
            return;
        }
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName())) {
                call.resolve(new JSObject().put("granted", true));
                return;
            }
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve(new JSObject().put("granted", false).put("opened", true));
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                call.resolve(new JSObject().put("granted", false).put("opened", true));
            } catch (Exception ex) {
                call.resolve(new JSObject().put("granted", false).put("opened", false));
            }
        }
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            call.resolve(new JSObject().put("granted", true));
            return;
        }
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am != null && am.canScheduleExactAlarms()) {
                call.resolve(new JSObject().put("granted", true));
                return;
            }
            Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve(new JSObject().put("granted", false).put("opened", true));
        } catch (Exception e) {
            call.resolve(new JSObject().put("granted", false).put("opened", false));
        }
    }

    @PluginMethod
    public void scheduleCloudSync(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        boolean clearPending = call.getBoolean("clearPending", false);
        String snapshotJson = call.getString("snapshotJson", "");
        boolean wifiOnlySync = call.getBoolean("wifiOnlySync", false);
        boolean forceSync = call.getBoolean("forceSync", false);
        boolean markPending = call.getBoolean("markPending", true);

        if (clearPending) {
            SharedPreferences.Editor ed = prefs.edit()
                .putBoolean("pending_upload", false)
                .putBoolean("deferred_sync_due", false)
                .putString("deferred_reason", "")
                .putInt("session_retry_count", 0)
                .putBoolean("force_sync_now", false)
                .putBoolean("js_sync_active", false)
                .remove("pending_snapshot")
                .putLong("last_native_sync_time", System.currentTimeMillis());
            if (snapshotJson != null && !snapshotJson.trim().isEmpty()) {
                ed.putString("latest_snapshot", snapshotJson);
            }
            ed.apply();
            android.app.job.JobScheduler scheduler =
                (android.app.job.JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler != null) {
                scheduler.cancel(BackgroundCloudSyncService.IMMEDIATE_JOB_ID);
            }
            call.resolve(new JSObject().put("queued", false).put("cleared", true));
            return;
        }

        if (snapshotJson == null || snapshotJson.trim().isEmpty()) {
            call.resolve(new JSObject().put("queued", false));
            return;
        }

        String freq = "realtime";
        try {
            JSONObject cfg = new JSONObject(prefs.getString("config_json", "{}"));
            freq = cfg.optString("syncFrequency", "realtime");
        } catch (Exception ignored) {}

        boolean effectiveMarkPending = forceSync || (markPending && "realtime".equals(freq));
        SharedPreferences.Editor ed = prefs.edit()
            .putString("latest_snapshot", snapshotJson);
        if (effectiveMarkPending) {
            ed.putString("pending_snapshot", snapshotJson)
              .putBoolean("pending_upload", true);
        }
        if (forceSync) {
            ed.putBoolean("force_sync_now", true);
        }
        ed.apply();

        boolean allowImmediateQueue =
            forceSync ||
            prefs.getBoolean("deferred_sync_due", false) ||
            effectiveMarkPending;

        if (allowImmediateQueue && !"manual".equals(freq)) {
            BackgroundCloudSyncService.scheduleImmediateSync(context, wifiOnlySync);
            call.resolve(new JSObject().put("queued", true));
        } else {
            call.resolve(new JSObject().put("queued", false).put("snapshotUpdated", true));
        }
    }

    @PluginMethod
    public void showSyncProgress(PluginCall call) {
        int progress = call.getInt("progress", 0);
        String title = call.getString("title", "⚡ أندرو • المزامنة السحابية");
        String message = call.getString("message", "");
        boolean ongoing = call.getBoolean("ongoing", true);
        boolean isError = call.getBoolean("isError", false);
        boolean isDeferred = call.getBoolean("isDeferred", false);
        Context context = getContext();

        if (ongoing && !isError && !isDeferred) {
            CloudSyncForegroundService.startOrUpdateJsHold(context, progress, title, message);
        } else {
            CloudSyncForegroundService.stopJsHoldAndNotify(
                context,
                progress,
                title,
                message,
                isError,
                isDeferred
            );
        }
        call.resolve(new JSObject().put("shown", true));
    }

    @PluginMethod
    public void triggerBackgroundSyncNow(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        String snapshotJson = call.getString("snapshotJson", "");
        boolean wifiOnlySync = call.getBoolean("wifiOnlySync", false);
        boolean showProgress = call.getBoolean("showProgress", true);

        SharedPreferences.Editor ed = prefs.edit();
        if (snapshotJson != null && !snapshotJson.trim().isEmpty()) {
            ed.putString("latest_snapshot", snapshotJson);
            ed.putString("pending_snapshot", snapshotJson);
        }
        ed.putBoolean("pending_upload", true);
        ed.putBoolean("force_sync_now", true);
        ed.putBoolean("js_sync_active", false);
        try {
            JSONObject cfg = new JSONObject(prefs.getString("config_json", "{}"));
            cfg.put("showSyncProgressNotification", showProgress);
            ed.putString("config_json", cfg.toString());
        } catch (Exception ignored) {}
        ed.apply();

        CloudSyncForegroundService.startNativeSync(context, wifiOnlySync, showProgress);
        call.resolve(new JSObject().put("queued", true));
    }

    @PluginMethod
    public void consumeSyncedCloudSnapshot(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String snapshot = prefs.getString("synced_cloud_snapshot", "");
        long syncedAt = prefs.getLong("synced_cloud_snapshot_ts", 0L);

        JSObject ret = new JSObject();
        if (snapshot == null || snapshot.trim().isEmpty()) {
            ret.put("hasSnapshot", false);
            call.resolve(ret);
            return;
        }

        prefs.edit()
            .remove("synced_cloud_snapshot")
            .remove("synced_cloud_snapshot_ts")
            .apply();

        ret.put("hasSnapshot", true);
        ret.put("snapshotJson", snapshot);
        ret.put("syncedAt", syncedAt);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearBackgroundSync(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        prefs.edit().clear().apply();
        BackgroundCloudSyncService.schedulePeriodicSync(context, "manual", false, false);
        call.resolve(new JSObject().put("cleared", true));
    }

    @PluginMethod
    public void consumePendingShortcut(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            MainActivity.PREFS_SHORTCUT_QUEUE,
            Context.MODE_PRIVATE
        );
        String raw = prefs.getString(MainActivity.KEY_PENDING_SHORTCUT, "");
        prefs.edit().remove(MainActivity.KEY_PENDING_SHORTCUT).apply();
        JSObject ret = new JSObject();
        if (raw == null || raw.trim().isEmpty()) {
            ret.put("hasShortcut", false);
            call.resolve(ret);
            return;
        }
        try {
            ret.put("hasShortcut", true);
            ret.put("payload", new JSObject(raw));
        } catch (Exception e) {
            ret.put("hasShortcut", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingQuickEntries(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            QuickEntryActivity.PREFS_QUICK_ENTRIES,
            Context.MODE_PRIVATE
        );
        String raw = prefs.getString(QuickEntryActivity.KEY_PENDING_ENTRIES, "[]");
        prefs.edit().putString(QuickEntryActivity.KEY_PENDING_ENTRIES, "[]").apply();
        JSObject ret = new JSObject();
        try {
            ret.put("entries", new JSArray(raw));
        } catch (Exception e) {
            ret.put("entries", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingShareTarget(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            MainActivity.PREFS_SHARE_QUEUE,
            Context.MODE_PRIVATE
        );
        String raw = prefs.getString(MainActivity.KEY_PENDING_SHARE, "");
        prefs.edit().remove(MainActivity.KEY_PENDING_SHARE).apply();
        JSObject ret = new JSObject();
        if (raw == null || raw.trim().isEmpty()) {
            ret.put("hasShare", false);
            call.resolve(ret);
            return;
        }
        try {
            JSObject parsed = new JSObject(raw);
            ret.put("hasShare", true);
            ret.put("payload", parsed);
        } catch (Exception e) {
            ret.put("hasShare", false);
        }
        call.resolve(ret);
    }

    private ShortcutInfoCompat buildShortcutInfo(Context context, String id, String shortLabel, String longLabel, String action, String extraParam, boolean useCustomLogo) {
        Intent intent;
        int iconRes;

        if ("app_launch".equals(action)) {
            intent = new Intent(context, MainActivity.class);
            intent.setAction(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_LAUNCHER);
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            iconRes = R.mipmap.ic_launcher_round;
        } else if ("barcode".equals(action) || "scan_camera".equals(action)) {
            intent = new Intent(context, InstantBarcodeActivity.class);
            intent.setAction("com.andrew.tailorapp.ACTION_INSTANT_BARCODE");
            iconRes = R.drawable.ic_shortcut_barcode;
        } else if ("quick_expense".equals(action)) {
            intent = new Intent(context, QuickEntryActivity.class);
            intent.setAction("com.andrew.tailorapp.ACTION_QUICK_ENTRY");
            intent.setData(Uri.parse("com.andrew.tailorapp://quick?mode=expense"));
            iconRes = R.drawable.ic_shortcut_expense;
        } else if ("quick_note".equals(action)) {
            intent = new Intent(context, QuickEntryActivity.class);
            intent.setAction("com.andrew.tailorapp.ACTION_QUICK_ENTRY");
            intent.setData(Uri.parse("com.andrew.tailorapp://quick?mode=note"));
            iconRes = R.drawable.ic_shortcut_note;
        } else {
            intent = new Intent(context, MainActivity.class);
            intent.setAction(Intent.ACTION_VIEW);
            String uriStr = "com.andrew.tailorapp://?shortcut=" + Uri.encode(action);
            if (extraParam != null && !extraParam.trim().isEmpty()) {
                uriStr += "&code=" + Uri.encode(extraParam.trim());
            }
            intent.setData(Uri.parse(uriStr));
            switch (action) {
                case "new_order":
                    iconRes = R.drawable.ic_shortcut_new_order;
                    break;
                case "pos":
                    iconRes = R.drawable.ic_shortcut_pos;
                    break;
                case "inventory":
                    iconRes = R.drawable.ic_shortcut_inventory;
                    break;
                case "stats":
                    iconRes = R.drawable.ic_shortcut_stats;
                    break;
                case "expenses":
                    iconRes = R.drawable.ic_shortcut_expenses;
                    break;
                case "search":
                    iconRes = R.drawable.ic_shortcut_search;
                    break;
                case "deliveries_today":
                    iconRes = R.drawable.ic_shortcut_deliveries;
                    break;
                case "calendar":
                    iconRes = R.drawable.ic_shortcut_calendar;
                    break;
                case "customers":
                    iconRes = R.drawable.ic_shortcut_customer;
                    break;
                case "employees":
                    iconRes = R.drawable.ic_shortcut_employees;
                    break;
                case "last_order":
                case "open_order":
                    iconRes = R.drawable.ic_shortcut_open_order;
                    break;
                case "cloud_sync":
                    iconRes = R.drawable.ic_shortcut_sync;
                    break;
                default:
                    iconRes = R.drawable.ic_shortcut_new_order;
                    break;
            }
        }

        IconCompat shortcutIcon;
        if (useCustomLogo || "app_launch".equals(action)) {
            Bitmap logoBmp = getAppLogoBitmap(context);
            if (logoBmp != null && !logoBmp.isRecycled()) {
                shortcutIcon = IconCompat.createWithBitmap(logoBmp);
            } else {
                shortcutIcon = IconCompat.createWithResource(context, iconRes);
            }
        } else {
            shortcutIcon = IconCompat.createWithResource(context, iconRes);
        }

        return new ShortcutInfoCompat.Builder(context, id)
            .setShortLabel(shortLabel != null && !shortLabel.trim().isEmpty() ? shortLabel.trim() : "أندرو")
            .setLongLabel(longLabel != null && !longLabel.trim().isEmpty() ? longLabel.trim() : shortLabel)
            .setIcon(shortcutIcon)
            .setIntent(intent)
            .build();
    }

    @PluginMethod
    public void updateDynamicShortcuts(PluginCall call) {
        Context context = getContext();
        JSArray items = call.getArray("shortcuts");
        if (items == null) {
            call.resolve(new JSObject().put("updated", 0));
            return;
        }
        try {
            java.util.List<ShortcutInfoCompat> list = new java.util.ArrayList<>();
            int maxDynamic = Math.min(4, items.length());
            for (int i = 0; i < maxDynamic; i++) {
                JSONObject obj = items.optJSONObject(i);
                if (obj == null) continue;
                String id = obj.optString("id", "dyn_" + i);
                String action = obj.optString("action", id);
                String shortLabel = obj.optString("shortLabel", "اختصار");
                String longLabel = obj.optString("longLabel", shortLabel);
                String extraCode = obj.optString("code", "");
                // Avoid duplicating static XML shortcut IDs inside dynamic shortcuts
                if ("scan_camera".equals(id) || "quick_expense".equals(id)) {
                    id = "dyn_" + id;
                }
                list.add(buildShortcutInfo(context, id, shortLabel, longLabel, action, extraCode, false));
            }
            boolean ok = ShortcutManagerCompat.setDynamicShortcuts(context, list);
            call.resolve(new JSObject().put("updated", list.size()).put("success", ok));
        } catch (Exception e) {
            call.resolve(new JSObject().put("updated", 0).put("error", e.getMessage()));
        }
    }

    @PluginMethod
    public void pinAppShortcut(PluginCall call) {
        Context context = getContext();
        String id = call.getString("id", "pin_shortcut");
        String action = call.getString("action", "barcode");
        String shortLabel = call.getString("shortLabel", "أندرو");
        String longLabel = call.getString("longLabel", shortLabel);
        String extraCode = call.getString("code", "");
        boolean useCustomLogo = call.getBoolean("useCustomLogo", false);

        if (!ShortcutManagerCompat.isRequestPinShortcutSupported(context)) {
            call.resolve(new JSObject().put("supported", false).put("pinned", false));
            return;
        }

        try {
            ShortcutInfoCompat info = buildShortcutInfo(
                context,
                "pin_" + id,
                shortLabel,
                longLabel,
                action,
                extraCode,
                useCustomLogo
            );
            boolean requested = ShortcutManagerCompat.requestPinShortcut(context, info, null);
            call.resolve(new JSObject().put("supported", true).put("pinned", requested));
        } catch (Exception e) {
            call.resolve(new JSObject().put("supported", true).put("pinned", false).put("error", e.getMessage()));
        }
    }

    @PluginMethod
    public void checkShortcutPinPermission(PluginCall call) {
        Context context = getContext();
        boolean supported = ShortcutManagerCompat.isRequestPinShortcutSupported(context);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_BRAND, Context.MODE_PRIVATE);
        boolean notificationsGranted = true;
        try {
            notificationsGranted = NotificationManagerCompat.from(context).areNotificationsEnabled();
        } catch (Exception ignored) {}
        String currentAlias = getCurrentEnabledLauncherAlias(context);
        String pendingAlias = prefs.getString(KEY_PENDING_ALIAS, "");
        call.resolve(
            new JSObject()
                .put("supported", supported)
                .put("dynamicLauncherIcon", true)
                .put("taskDescriptionSupported", true)
                .put("notificationsGranted", notificationsGranted)
                .put("currentAlias", currentAlias)
                .put("pendingAlias", pendingAlias != null ? pendingAlias : "")
                .put("splashBgColor", prefs.getString(KEY_SPLASH_BG, "#0f172a"))
                .put("logoBgColor", prefs.getString(KEY_LOGO_BG, "transparent"))
                .put("logoMaskColor", prefs.getString(KEY_LOGO_MASK, "gold"))
        );
    }

    @PluginMethod
    public void updateHomeWidgetStats(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            AndrewWidgetProvider.PREFS_WIDGET,
            Context.MODE_PRIVATE
        );
        prefs.edit()
            .putString("shopName", call.getString("shopName", "أندرو"))
            .putInt("todayDeliveries", call.getInt("todayDeliveries", 0))
            .putInt("urgentCount", call.getInt("urgentCount", 0))
            .putInt("activeCount", call.getInt("activeCount", 0))
            .putString("todaySales", call.getString("todaySales", "0"))
            .putBoolean("privacyMode", call.getBoolean("privacyMode", false))
            .apply();

        AndrewWidgetProvider.updateAllWidgets(context);
        call.resolve(new JSObject().put("updated", true));
    }

    private BluetoothAdapter getBtAdapter(Context context) {
        try {
            BluetoothManager manager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
            if (manager != null && manager.getAdapter() != null) {
                return manager.getAdapter();
            }
        } catch (Exception ignored) {}
        try {
            return BluetoothAdapter.getDefaultAdapter();
        } catch (Exception ignored) {
            return null;
        }
    }

    private boolean hasBluetoothConnectPermission(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT)
                == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private void closeActiveBtSocketLocked() {
        try {
            if (activeBtOut != null) {
                activeBtOut.close();
            }
        } catch (Exception ignored) {}
        try {
            if (activeBtSocket != null) {
                activeBtSocket.close();
            }
        } catch (Exception ignored) {}
        activeBtOut = null;
        activeBtSocket = null;
    }

    private boolean isLikelyThermalPrinterName(String name) {
        if (name == null) return false;
        String low = name.toLowerCase();
        return low.contains("print")
            || low.contains("pos")
            || low.contains("xp-")
            || low.contains("xprinter")
            || low.contains("mtp")
            || low.contains("rpp")
            || low.contains("pt-")
            || low.contains("gp-")
            || low.contains("zebra")
            || low.contains("tsc")
            || low.contains("star")
            || low.contains("bixolon")
            || low.contains("sunmi")
            || low.contains("epson")
            || low.contains("inner");
    }

    private boolean isPlaceholderBtLabel(String value) {
        if (value == null) return true;
        String trimmed = value.trim();
        if (trimmed.isEmpty()) return true;
        return trimmed.startsWith("★")
            || trimmed.startsWith("جهاز بلوتوث")
            || trimmed.startsWith("طابعة بلوتوث")
            || trimmed.startsWith("طابعة البلوتوث")
            || "SYSTEM_DEFAULT".equals(trimmed)
            || "PDF_EXPORT".equals(trimmed)
            || "POS_THERMAL_80MM".equals(trimmed)
            || "POS_THERMAL_58MM".equals(trimmed)
            || "TSPL_BARCODE_50X30".equals(trimmed)
            || "RAWBT_DIRECT".equals(trimmed);
    }

    private String normalizeBtToken(String value) {
        return value == null ? "" : value.trim().toLowerCase().replaceAll("[\\s\\-_:*★]+", "");
    }

    private BluetoothDevice findBondedPrinterDevice(BluetoothAdapter adapter, String targetAddress, String targetName) {
        if (adapter == null) return null;
        Set<BluetoothDevice> bonded = null;
        try {
            bonded = adapter.getBondedDevices();
        } catch (SecurityException ignored) {}
        if (bonded == null || bonded.isEmpty()) return null;

        String cleanAddr = (targetAddress != null && !isPlaceholderBtLabel(targetAddress)) ? targetAddress.trim() : "";
        String cleanName = (targetName != null && !isPlaceholderBtLabel(targetName)) ? targetName.trim() : "";

        // 1. Exact MAC match
        if (!cleanAddr.isEmpty()) {
            for (BluetoothDevice d : bonded) {
                if (d != null && d.getAddress() != null && d.getAddress().equalsIgnoreCase(cleanAddr)) {
                    return d;
                }
            }
        }

        // 2. Match targetName (or non-MAC cleanAddr passed as hint) by exact / partial / normalized name
        String nameQuery = !cleanName.isEmpty() ? cleanName : (!cleanAddr.contains(":") ? cleanAddr : "");
        if (!nameQuery.isEmpty()) {
            String queryLow = nameQuery.toLowerCase();
            String queryNorm = normalizeBtToken(nameQuery);
            for (BluetoothDevice d : bonded) {
                String dn = null;
                try { dn = d.getName(); } catch (SecurityException ignored) {}
                if (dn != null && dn.trim().equalsIgnoreCase(nameQuery)) {
                    return d;
                }
            }
            for (BluetoothDevice d : bonded) {
                String dn = null;
                try { dn = d.getName(); } catch (SecurityException ignored) {}
                if (dn != null) {
                    String dnLow = dn.trim().toLowerCase();
                    String dnNorm = normalizeBtToken(dn);
                    if (dnLow.contains(queryLow)
                        || queryLow.contains(dnLow)
                        || (!queryNorm.isEmpty() && !dnNorm.isEmpty() && (dnNorm.contains(queryNorm) || queryNorm.contains(dnNorm)))) {
                        return d;
                    }
                }
            }
        }

        // 3. Single bonded device or single bonded likely thermal printer fallback
        if (bonded.size() == 1) {
            return bonded.iterator().next();
        }
        BluetoothDevice singleLikelyPrinter = null;
        int likelyCount = 0;
        for (BluetoothDevice d : bonded) {
            String dn = null;
            try { dn = d.getName(); } catch (SecurityException ignored) {}
            if (isLikelyThermalPrinterName(dn)) {
                singleLikelyPrinter = d;
                likelyCount++;
            }
        }
        if (likelyCount == 1 && singleLikelyPrinter != null) {
            return singleLikelyPrinter;
        }
        return null;
    }

    private void closeQuietly(BluetoothSocket sock) {
        if (sock != null) {
            try {
                sock.close();
            } catch (Exception ignored) {}
        }
    }

    private BluetoothSocket openRfcommSocket(BluetoothAdapter adapter, BluetoothDevice device) throws IOException {
        try {
            adapter.cancelDiscovery();
        } catch (SecurityException ignored) {}

        IOException lastEx = null;
        // Attempt 1: Standard SPP UUID socket
        BluetoothSocket sock = null;
        try {
            sock = device.createRfcommSocketToServiceRecord(SPP_UUID);
            sock.connect();
            return sock;
        } catch (SecurityException se) {
            closeQuietly(sock);
            throw new IOException("صلاحية البلوتوث غير ممنوحة.");
        } catch (IOException e) {
            closeQuietly(sock);
            lastEx = e;
        }

        // Attempt 2: Brief wait + reflection RFCOMM channel 1 fallback (handles power-cycled Chinese thermal printers)
        try {
            Thread.sleep(250);
        } catch (InterruptedException ignored) {}

        BluetoothSocket fallbackSock = null;
        try {
            Method m = device.getClass().getMethod("createRfcommSocket", int.class);
            fallbackSock = (BluetoothSocket) m.invoke(device, 1);
            if (fallbackSock != null) {
                fallbackSock.connect();
                return fallbackSock;
            }
        } catch (Exception e) {
            closeQuietly(fallbackSock);
            if (e instanceof IOException) {
                lastEx = (IOException) e;
            } else if (e.getCause() instanceof IOException) {
                lastEx = (IOException) e.getCause();
            }
        }

        // Attempt 3: Retry standard SPP socket after BLE/BT stack settle
        BluetoothSocket retrySock = null;
        try {
            Thread.sleep(350);
            retrySock = device.createRfcommSocketToServiceRecord(SPP_UUID);
            retrySock.connect();
            return retrySock;
        } catch (Exception e) {
            closeQuietly(retrySock);
            if (e instanceof IOException) {
                lastEx = (IOException) e;
            }
        }

        throw lastEx != null ? lastEx : new IOException("تعذر فتح اتصال البلوتوث مع الطابعة.");
    }

    private JSObject connectOrReconnectInternal(Context context, String reqAddress, String reqName, boolean forceReconnect) {
        JSObject res = new JSObject();
        BluetoothAdapter adapter = getBtAdapter(context);
        if (adapter == null) {
            res.put("isConnected", false);
            res.put("error", "الجهاز لا يدعم البلوتوث.");
            return res;
        }
        if (!adapter.isEnabled()) {
            res.put("isConnected", false);
            res.put("error", "يرجى تفعيل البلوتوث في الهاتف أولاً.");
            return res;
        }
        if (!hasBluetoothConnectPermission(context)) {
            res.put("isConnected", false);
            res.put("error", "صلاحية البلوتوث (الأجهزة القريبة) مطلوبة للاتصال بالطابعة.");
            return res;
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_BT_PRINTER, Context.MODE_PRIVATE);
        String savedAddr = prefs.getString(KEY_BT_ADDRESS, "");
        String savedName = prefs.getString(KEY_BT_NAME, "");

        String targetAddr = !isPlaceholderBtLabel(reqAddress)
            ? reqAddress.trim()
            : savedAddr;
        String targetName = !isPlaceholderBtLabel(reqName)
            ? reqName.trim()
            : savedName;

        if (targetAddr.isEmpty()) targetAddr = savedAddr;
        if (targetName.isEmpty()) targetName = savedName;

        synchronized (btLock) {
            if (!forceReconnect && activeBtSocket != null && activeBtSocket.isConnected() && activeBtOut != null) {
                boolean sameTarget = (targetAddr == null || targetAddr.isEmpty())
                    || (activeBtAddress != null && activeBtAddress.equalsIgnoreCase(targetAddr))
                    || (activeBtName != null && !targetName.isEmpty() && activeBtName.equalsIgnoreCase(targetName));
                if (sameTarget) {
                    res.put("isConnected", true);
                    res.put("deviceName", activeBtName != null ? activeBtName : "طابعة بلوتوث حرارية");
                    res.put("address", activeBtAddress != null ? activeBtAddress : "");
                    return res;
                }
            }

            closeActiveBtSocketLocked();

            BluetoothDevice device = findBondedPrinterDevice(adapter, targetAddr, targetName);
            if (device == null) {
                res.put("isConnected", false);
                res.put("error", "لم يتم العثور على طابعة بلوتوث مقترنة. تأكد من اقتران الطابعة من إعدادات بلوتوث الهاتف.");
                return res;
            }

            try {
                BluetoothSocket sock = openRfcommSocket(adapter, device);
                OutputStream out = sock.getOutputStream();
                activeBtSocket = sock;
                activeBtOut = out;
                activeBtAddress = device.getAddress();
                try {
                    String dn = device.getName();
                    activeBtName = (dn != null && !dn.trim().isEmpty()) ? dn.trim() : device.getAddress();
                } catch (SecurityException se) {
                    activeBtName = device.getAddress();
                }

                prefs.edit()
                    .putString(KEY_BT_ADDRESS, activeBtAddress)
                    .putString(KEY_BT_NAME, activeBtName)
                    .apply();

                res.put("isConnected", true);
                res.put("deviceName", activeBtName);
                res.put("address", activeBtAddress);
                return res;
            } catch (Exception e) {
                closeActiveBtSocketLocked();
                res.put("isConnected", false);
                res.put("error", "تعذر الاتصال بالطابعة (" + (targetName.isEmpty() ? targetAddr : targetName) + "). تأكد من تشغيل الطابعة.");
                return res;
            }
        }
    }

    @PluginMethod
    public void listBondedBluetoothPrinters(PluginCall call) {
        Context context = getContext();
        BluetoothAdapter adapter = getBtAdapter(context);
        JSObject ret = new JSObject();
        if (adapter == null) {
            ret.put("supported", false);
            ret.put("devices", new JSArray());
            ret.put("error", "الجهاز لا يدعم البلوتوث.");
            call.resolve(ret);
            return;
        }
        if (!hasBluetoothConnectPermission(context)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getActivity() != null) {
                ActivityCompat.requestPermissions(
                    getActivity(),
                    new String[]{ Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN },
                    REQ_BT_CONNECT_CODE
                );
            }
            ret.put("supported", true);
            ret.put("permissionMissing", true);
            ret.put("bluetoothEnabled", adapter.isEnabled());
            ret.put("devices", new JSArray());
            ret.put("error", "يرجى الموافقة على صلاحية الأجهزة القريبة (البلوتوث) ثم المحاولة مرة أخرى.");
            call.resolve(ret);
            return;
        }

        JSArray list = new JSArray();
        try {
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                for (BluetoothDevice d : bonded) {
                    if (d == null) continue;
                    String name = d.getName();
                    String addr = d.getAddress();
                    JSObject item = new JSObject();
                    item.put("name", (name != null && !name.trim().isEmpty()) ? name.trim() : addr);
                    item.put("address", addr != null ? addr : "");
                    item.put("isLikelyPrinter", isLikelyThermalPrinterName(name));
                    list.put(item);
                }
            }
        } catch (SecurityException se) {
            ret.put("error", "صلاحية البلوتوث غير ممنوحة.");
        }

        ret.put("supported", true);
        ret.put("bluetoothEnabled", adapter.isEnabled());
        ret.put("devices", list);
        call.resolve(ret);
    }

    @PluginMethod
    public void connectBluetoothPrinter(PluginCall call) {
        Context context = getContext();
        String address = call.getString("address", "");
        String name = call.getString("name", "");
        if (!hasBluetoothConnectPermission(context)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getActivity() != null) {
                ActivityCompat.requestPermissions(
                    getActivity(),
                    new String[]{ Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN },
                    REQ_BT_CONNECT_CODE
                );
            }
            JSObject err = new JSObject();
            err.put("isConnected", false);
            err.put("error", "يرجى السماح بصلاحية البلوتوث أولاً ثم إعادة المحاولة.");
            call.resolve(err);
            return;
        }
        btExecutor.execute(() -> {
            JSObject res = connectOrReconnectInternal(context, address, name, false);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void autoConnectBluetoothPrinterNative(PluginCall call) {
        Context context = getContext();
        String address = call.getString("address", "");
        String name = call.getString("name", "");
        btExecutor.execute(() -> {
            JSObject res = connectOrReconnectInternal(context, address, name, false);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void sendBluetoothRawBytes(PluginCall call) {
        Context context = getContext();
        String base64 = call.getString("dataBase64", "");
        String address = call.getString("address", "");
        String name = call.getString("name", "");

        if (base64 == null || base64.isEmpty()) {
            call.resolve(new JSObject().put("success", false).put("error", "بيانات الطباعة فارغة."));
            return;
        }

        byte[] rawBytes;
        try {
            rawBytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (Exception e) {
            call.resolve(new JSObject().put("success", false).put("error", "تعذر فك تشفير بيانات الطباعة."));
            return;
        }

        btExecutor.execute(() -> {
            synchronized (btLock) {
                for (int attempt = 0; attempt < 2; attempt++) {
                    boolean forceReconnect = attempt > 0;
                    JSObject conn = connectOrReconnectInternal(context, address, name, forceReconnect);
                    if (!conn.optBoolean("isConnected", false)) {
                        if (attempt == 1) {
                            call.resolve(new JSObject()
                                .put("success", false)
                                .put("error", conn.optString("error", "تعذر الاتصال بالطابعة.")));
                            return;
                        }
                        continue;
                    }

                    try {
                        if (activeBtOut == null) {
                            throw new IOException("Bluetooth output stream is null");
                        }
                        int chunkSize = 512;
                        for (int i = 0; i < rawBytes.length; i += chunkSize) {
                            int len = Math.min(chunkSize, rawBytes.length - i);
                            activeBtOut.write(rawBytes, i, len);
                            activeBtOut.flush();
                            if (i + len < rawBytes.length) {
                                try { Thread.sleep(15); } catch (InterruptedException ignored) {}
                            }
                        }
                        call.resolve(new JSObject()
                            .put("success", true)
                            .put("deviceName", activeBtName != null ? activeBtName : "طابعة بلوتوث حرارية"));
                        return;
                    } catch (Exception writeErr) {
                        // Socket died (e.g. printer was powered off & back on) - close stale socket and retry once!
                        closeActiveBtSocketLocked();
                        if (attempt == 1) {
                            call.resolve(new JSObject()
                                .put("success", false)
                                .put("error", "انقطع الاتصال بطابعة البلوتوث أثناء الطباعة. تأكد من تشغيل الطابعة ثم أعد المحاولة."));
                            return;
                        }
                        try { Thread.sleep(250); } catch (InterruptedException ignored) {}
                    }
                }
            }
        });
    }

    @PluginMethod
    public void isBluetoothPrinterConnected(PluginCall call) {
        JSObject res = new JSObject();
        synchronized (btLock) {
            boolean connected = activeBtSocket != null && activeBtSocket.isConnected() && activeBtOut != null;
            res.put("isConnected", connected);
            if (connected) {
                res.put("deviceName", activeBtName != null ? activeBtName : "");
                res.put("address", activeBtAddress != null ? activeBtAddress : "");
            }
        }
        call.resolve(res);
    }

    @PluginMethod
    public void getSavedBluetoothPrinter(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_BT_PRINTER, Context.MODE_PRIVATE);
        String addr = prefs.getString(KEY_BT_ADDRESS, "");
        String name = prefs.getString(KEY_BT_NAME, "");
        boolean hasPrinter = (addr != null && !addr.trim().isEmpty()) || (name != null && !name.trim().isEmpty());
        boolean isBonded = false;
        boolean connected = false;

        BluetoothAdapter adapter = getBtAdapter(context);
        if (hasPrinter && adapter != null && hasBluetoothConnectPermission(context)) {
            BluetoothDevice matched = findBondedPrinterDevice(adapter, addr, name);
            if (matched != null) {
                isBonded = true;
                if ((addr == null || addr.trim().isEmpty()) && matched.getAddress() != null) {
                    addr = matched.getAddress();
                }
                try {
                    String dn = matched.getName();
                    if ((name == null || name.trim().isEmpty()) && dn != null && !dn.trim().isEmpty()) {
                        name = dn.trim();
                    }
                } catch (SecurityException ignored) {}
            }
        }
        synchronized (btLock) {
            connected = activeBtSocket != null && activeBtSocket.isConnected() && activeBtOut != null;
        }
        JSObject res = new JSObject();
        res.put("hasPrinter", hasPrinter);
        res.put("address", addr != null ? addr : "");
        res.put("name", name != null ? name : "");
        res.put("isBonded", isBonded);
        res.put("isConnected", connected);
        call.resolve(res);
    }

    @PluginMethod
    public void disconnectBluetoothPrinter(PluginCall call) {
        boolean forget = call.getBoolean("forget", false);
        Context context = getContext();
        synchronized (btLock) {
            closeActiveBtSocketLocked();
            activeBtAddress = null;
            activeBtName = null;
        }
        if (forget) {
            try {
                context.getSharedPreferences(PREFS_BT_PRINTER, Context.MODE_PRIVATE)
                    .edit()
                    .clear()
                    .apply();
            } catch (Exception ignored) {}
        }
        call.resolve(new JSObject().put("disconnected", true));
    }

    @PluginMethod
    public void checkRuntimeHardwarePermissions(PluginCall call) {
        Context context = getContext();
        boolean recordAudio = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;

        boolean mediaImages;
        if (Build.VERSION.SDK_INT >= 33) {
            boolean fullImages = ContextCompat.checkSelfPermission(context, "android.permission.READ_MEDIA_IMAGES")
                == PackageManager.PERMISSION_GRANTED;
            boolean userSelected = Build.VERSION.SDK_INT >= 34 &&
                ContextCompat.checkSelfPermission(context, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED")
                    == PackageManager.PERMISSION_GRANTED;
            mediaImages = fullImages || userSelected;
        } else {
            mediaImages = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
        }

        boolean bluetoothConnect = hasBluetoothConnectPermission(context);
        boolean bluetoothScan = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            ? ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED
            : true;

        boolean usbSupported = context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_USB_HOST);
        int usbDeviceCount = 0;
        boolean usbAllGranted = true;
        try {
            UsbManager usbManager = (UsbManager) context.getSystemService(Context.USB_SERVICE);
            if (usbManager != null) {
                java.util.HashMap<String, UsbDevice> devices = usbManager.getDeviceList();
                if (devices != null) {
                    usbDeviceCount = devices.size();
                    for (UsbDevice dev : devices.values()) {
                        if (dev != null && !usbManager.hasPermission(dev)) {
                            usbAllGranted = false;
                            break;
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        boolean contactsGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
            == PackageManager.PERMISSION_GRANTED;
        boolean callLogGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG)
            == PackageManager.PERMISSION_GRANTED;
        boolean cameraGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA)
            == PackageManager.PERMISSION_GRANTED;
        boolean hasCameraFlash = context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH);

        boolean writeExternalStorage = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            || ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;

        boolean nearbyWifi = Build.VERSION.SDK_INT >= 33
            ? ContextCompat.checkSelfPermission(context, "android.permission.NEARBY_WIFI_DEVICES")
                == PackageManager.PERMISSION_GRANTED
            : ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;

        boolean wifiEnabled = true;
        try {
            WifiManager wifiManager = (WifiManager) context.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifiManager != null) {
                wifiEnabled = wifiManager.isWifiEnabled();
            }
        } catch (Exception ignored) {}

        JSObject ret = new JSObject();
        ret.put("recordAudio", recordAudio);
        ret.put("mediaImages", mediaImages);
        ret.put("mediaPhotos", mediaImages);
        ret.put("writeExternalStorage", writeExternalStorage);
        ret.put("bluetoothConnect", bluetoothConnect);
        ret.put("bluetoothScan", bluetoothScan);
        ret.put("nearbyWifi", nearbyWifi);
        ret.put("wifiEnabled", wifiEnabled);
        ret.put("usbSupported", usbSupported);
        ret.put("usbDeviceCount", usbDeviceCount);
        ret.put("usbAllGranted", usbAllGranted);
        ret.put("contacts", contactsGranted);
        ret.put("callLog", callLogGranted);
        ret.put("camera", cameraGranted);
        ret.put("hasCameraFlash", hasCameraFlash);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestRuntimeHardwarePermission(PluginCall call) {
        Context context = getContext();
        String permType = call.getString("permission", "");
        if (getActivity() == null) {
            call.resolve(new JSObject().put("granted", false));
            return;
        }

        if ("microphone".equals(permType)) {
            boolean already = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
            if (already) {
                call.resolve(new JSObject().put("granted", true).put("requested", false));
                return;
            }
            requestAndAwaitRuntimePerms(call, 44092, new String[]{ Manifest.permission.RECORD_AUDIO });
            return;
        }

        if ("photos".equals(permType) || "storage".equals(permType)) {
            java.util.List<String> perms = new java.util.ArrayList<>();
            boolean already;
            if (Build.VERSION.SDK_INT >= 33) {
                boolean fullImages = ContextCompat.checkSelfPermission(context, "android.permission.READ_MEDIA_IMAGES")
                    == PackageManager.PERMISSION_GRANTED;
                boolean userSelected = Build.VERSION.SDK_INT >= 34 &&
                    ContextCompat.checkSelfPermission(context, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED")
                        == PackageManager.PERMISSION_GRANTED;
                already = fullImages || userSelected;
                if (!already) {
                    perms.add("android.permission.READ_MEDIA_IMAGES");
                    if (Build.VERSION.SDK_INT >= 34) {
                        perms.add("android.permission.READ_MEDIA_VISUAL_USER_SELECTED");
                    }
                }
            } else {
                boolean readOk = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE)
                    == PackageManager.PERMISSION_GRANTED;
                boolean writeOk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ||
                    ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                        == PackageManager.PERMISSION_GRANTED;
                already = readOk && writeOk;
                if (!readOk) {
                    perms.add(Manifest.permission.READ_EXTERNAL_STORAGE);
                }
                if (!writeOk && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    perms.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
                }
            }
            if (!perms.isEmpty()) {
                requestAndAwaitRuntimePerms(call, 44093, perms.toArray(new String[0]));
                return;
            }
            call.resolve(new JSObject().put("granted", already).put("requested", false));
            return;
        }

        if ("bluetooth".equals(permType)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                boolean connectGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT)
                    == PackageManager.PERMISSION_GRANTED;
                boolean scanGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_SCAN)
                    == PackageManager.PERMISSION_GRANTED;
                boolean already = connectGranted && scanGranted;
                if (already) {
                    call.resolve(new JSObject().put("granted", true).put("requested", false));
                    return;
                }
                requestAndAwaitRuntimePerms(
                    call,
                    REQ_BT_CONNECT_CODE,
                    new String[]{ Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN }
                );
                return;
            }
            call.resolve(new JSObject().put("granted", true).put("requested", false));
            return;
        }

        if ("usb".equals(permType)) {
            boolean usbSupported = context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_USB_HOST);
            UsbManager usbManager = (UsbManager) context.getSystemService(Context.USB_SERVICE);
            if (!usbSupported || usbManager == null) {
                call.resolve(new JSObject().put("granted", false).put("requested", false).put("deviceCount", 0));
                return;
            }
            try {
                java.util.HashMap<String, UsbDevice> devices = usbManager.getDeviceList();
                int count = devices != null ? devices.size() : 0;
                UsbDevice pendingDevice = null;
                if (devices != null) {
                    for (UsbDevice dev : devices.values()) {
                        if (dev != null && !usbManager.hasPermission(dev)) {
                            pendingDevice = dev;
                            break;
                        }
                    }
                }
                if (pendingDevice != null) {
                    Intent permIntent = new Intent("com.andrew.tailorapp.USB_PERMISSION");
                    permIntent.setPackage(context.getPackageName());
                    int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                        ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
                        : PendingIntent.FLAG_UPDATE_CURRENT;
                    PendingIntent pi = PendingIntent.getBroadcast(context, 44094, permIntent, flags);
                    usbManager.requestPermission(pendingDevice, pi);
                    String devName = pendingDevice.getProductName() != null
                        ? pendingDevice.getProductName()
                        : pendingDevice.getDeviceName();
                    call.resolve(new JSObject()
                        .put("granted", false)
                        .put("requested", true)
                        .put("deviceCount", count)
                        .put("deviceName", devName));
                    return;
                }
                call.resolve(new JSObject()
                    .put("granted", true)
                    .put("requested", false)
                    .put("deviceCount", count));
                return;
            } catch (Exception e) {
                call.resolve(new JSObject().put("granted", false).put("requested", false));
                return;
            }
        }

        if ("contacts".equals(permType)) {
            boolean already = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
                == PackageManager.PERMISSION_GRANTED;
            if (already) {
                call.resolve(new JSObject().put("granted", true).put("requested", false));
                return;
            }
            requestAndAwaitRuntimePerms(call, 44096, new String[]{ Manifest.permission.READ_CONTACTS });
            return;
        }

        if ("call_log".equals(permType)) {
            boolean already = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG)
                == PackageManager.PERMISSION_GRANTED;
            if (already) {
                call.resolve(new JSObject().put("granted", true).put("requested", false));
                return;
            }
            requestAndAwaitRuntimePerms(call, 44097, new String[]{ Manifest.permission.READ_CALL_LOG });
            return;
        }

        if ("camera".equals(permType)) {
            boolean already = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED;
            if (already) {
                call.resolve(new JSObject().put("granted", true).put("requested", false));
                return;
            }
            requestAndAwaitRuntimePerms(call, 44098, new String[]{ Manifest.permission.CAMERA });
            return;
        }

        if ("nearby_wifi".equals(permType)) {
            String wifiPerm = Build.VERSION.SDK_INT >= 33
                ? "android.permission.NEARBY_WIFI_DEVICES"
                : Manifest.permission.ACCESS_FINE_LOCATION;
            boolean already = ContextCompat.checkSelfPermission(context, wifiPerm)
                == PackageManager.PERMISSION_GRANTED;
            if (already) {
                call.resolve(new JSObject().put("granted", true).put("requested", false));
                return;
            }
            requestAndAwaitRuntimePerms(call, 44099, new String[]{ wifiPerm });
            return;
        }

        call.resolve(new JSObject().put("granted", false));
    }

    @PluginMethod
    public void listUsbPrinters(PluginCall call) {
        Context context = getContext();
        UsbManager usbManager = (UsbManager) context.getSystemService(Context.USB_SERVICE);
        JSArray devicesArray = new JSArray();
        if (usbManager == null) {
            call.resolve(new JSObject().put("devices", devicesArray));
            return;
        }
        try {
            java.util.HashMap<String, UsbDevice> devMap = usbManager.getDeviceList();
            if (devMap != null) {
                for (UsbDevice dev : devMap.values()) {
                    if (dev == null) continue;
                    boolean hasPrinterClass = dev.getDeviceClass() == UsbConstants.USB_CLASS_PRINTER;
                    boolean hasBulkOut = false;
                    for (int i = 0; i < dev.getInterfaceCount(); i++) {
                        UsbInterface iface = dev.getInterface(i);
                        if (iface.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) {
                            hasPrinterClass = true;
                        }
                        for (int e = 0; e < iface.getEndpointCount(); e++) {
                            UsbEndpoint ep = iface.getEndpoint(e);
                            if (ep.getDirection() == UsbConstants.USB_DIR_OUT &&
                                ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                                hasBulkOut = true;
                            }
                        }
                    }
                    String pName = dev.getProductName() != null ? dev.getProductName() : dev.getDeviceName();
                    JSObject item = new JSObject();
                    item.put("deviceId", dev.getDeviceId());
                    item.put("deviceName", dev.getDeviceName());
                    item.put("productName", pName);
                    item.put("vendorId", dev.getVendorId());
                    item.put("productId", dev.getProductId());
                    item.put("hasPermission", usbManager.hasPermission(dev));
                    item.put("isLikelyPrinter", hasPrinterClass || hasBulkOut);
                    devicesArray.put(item);
                }
            }
        } catch (Exception ignored) {}
        call.resolve(new JSObject().put("devices", devicesArray));
    }

    @PluginMethod
    public void sendUsbRawBytes(PluginCall call) {
        String dataBase64 = call.getString("dataBase64", "");
        int targetDeviceId = call.getInt("deviceId", -1);
        if (dataBase64 == null || dataBase64.isEmpty()) {
            call.resolve(new JSObject().put("success", false).put("error", "لا توجد بيانات طباعة لإرسالها."));
            return;
        }

        final Context context = getContext();
        final UsbManager usbManager = (UsbManager) context.getSystemService(Context.USB_SERVICE);
        if (usbManager == null) {
            call.resolve(new JSObject().put("success", false).put("error", "خدمة USB OTG غير متوفرة في هذا الجهاز."));
            return;
        }

        final byte[] bytes;
        try {
            bytes = Base64.decode(dataBase64, Base64.DEFAULT);
        } catch (Exception e) {
            call.resolve(new JSObject().put("success", false).put("error", "فشل ترميز بيانات الطباعة."));
            return;
        }

        btExecutor.execute(() -> {
            UsbDevice chosenDevice = null;
            try {
                java.util.HashMap<String, UsbDevice> devMap = usbManager.getDeviceList();
                if (devMap != null) {
                    for (UsbDevice dev : devMap.values()) {
                        if (dev == null) continue;
                        if (targetDeviceId > 0 && dev.getDeviceId() == targetDeviceId) {
                            chosenDevice = dev;
                            break;
                        }
                        if (chosenDevice == null) {
                            chosenDevice = dev;
                        }
                        for (int i = 0; i < dev.getInterfaceCount(); i++) {
                            if (dev.getInterface(i).getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) {
                                chosenDevice = dev;
                                break;
                            }
                        }
                    }
                }
            } catch (Exception ignored) {}

            if (chosenDevice == null) {
                call.resolve(new JSObject().put("success", false).put("error", "لم يتم العثور على طابعة متصلة عبر كابل USB OTG."));
                return;
            }

            if (!usbManager.hasPermission(chosenDevice)) {
                try {
                    Intent permIntent = new Intent("com.andrew.tailorapp.USB_PERMISSION");
                    permIntent.setPackage(context.getPackageName());
                    int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                        ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
                        : PendingIntent.FLAG_UPDATE_CURRENT;
                    PendingIntent pi = PendingIntent.getBroadcast(context, 44095, permIntent, flags);
                    usbManager.requestPermission(chosenDevice, pi);
                } catch (Exception ignored) {}
                call.resolve(new JSObject().put("success", false).put("error", "يرجى الموافقة على إذن استخدام طابعة USB OTG ثم إعادة المحاولة."));
                return;
            }

            UsbInterface targetInterface = null;
            UsbEndpoint outEndpoint = null;
            for (int i = 0; i < chosenDevice.getInterfaceCount(); i++) {
                UsbInterface iface = chosenDevice.getInterface(i);
                for (int e = 0; e < iface.getEndpointCount(); e++) {
                    UsbEndpoint ep = iface.getEndpoint(e);
                    if (ep.getDirection() == UsbConstants.USB_DIR_OUT &&
                        (ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK ||
                         ep.getType() == UsbConstants.USB_ENDPOINT_XFER_INT)) {
                        targetInterface = iface;
                        outEndpoint = ep;
                        if (iface.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) {
                            break;
                        }
                    }
                }
                if (targetInterface != null && targetInterface.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) {
                    break;
                }
            }

            if (targetInterface == null || outEndpoint == null) {
                call.resolve(new JSObject().put("success", false).put("error", "لا يدعم جهاز USB هذا استقبال أوامر الطباعة المباشرة (OUT Endpoint)."));
                return;
            }

            UsbDeviceConnection conn = null;
            try {
                conn = usbManager.openDevice(chosenDevice);
                if (conn == null) {
                    call.resolve(new JSObject().put("success", false).put("error", "تعذر فتح اتصال مع طابعة USB OTG."));
                    return;
                }
                if (!conn.claimInterface(targetInterface, true)) {
                    call.resolve(new JSObject().put("success", false).put("error", "منفذ طابعة USB مشغول حالياً."));
                    return;
                }

                int totalWritten = 0;
                int chunkSize = 4096;
                for (int offset = 0; offset < bytes.length; offset += chunkSize) {
                    int len = Math.min(chunkSize, bytes.length - offset);
                    byte[] slice = new byte[len];
                    System.arraycopy(bytes, offset, slice, 0, len);
                    int written = conn.bulkTransfer(outEndpoint, slice, len, 4000);
                    if (written < 0) {
                        call.resolve(new JSObject().put("success", false).put("error", "انقطع الاتصال أثناء إرسال البيانات عبر USB OTG."));
                        return;
                    }
                    totalWritten += written;
                }

                String pName = chosenDevice.getProductName() != null
                    ? chosenDevice.getProductName()
                    : chosenDevice.getDeviceName();
                call.resolve(new JSObject()
                    .put("success", true)
                    .put("bytesWritten", totalWritten)
                    .put("deviceName", pName));
            } catch (Exception ex) {
                call.resolve(new JSObject().put("success", false).put("error", ex.getMessage() != null ? ex.getMessage() : "USB OTG print error"));
            } finally {
                if (conn != null) {
                    try {
                        conn.releaseInterface(targetInterface);
                    } catch (Exception ignored) {}
                    try {
                        conn.close();
                    } catch (Exception ignored) {}
                }
            }
        });
    }

    @PluginMethod
    public void getPhoneContacts(PluginCall call) {
        Context context = getContext();
        boolean granted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
            == PackageManager.PERMISSION_GRANTED;
        if (!granted) {
            call.resolve(new JSObject().put("granted", false).put("contacts", new JSArray()));
            return;
        }

        JSArray list = new JSArray();
        java.util.HashSet<String> seenPhones = new java.util.HashSet<>();
        Cursor cursor = null;
        try {
            ContentResolver cr = context.getContentResolver();
            cursor = cr.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[]{
                    ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                null,
                null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
            );
            if (cursor != null) {
                int idIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID);
                int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                while (cursor.moveToNext() && list.length() < 600) {
                    String rawNum = numIdx >= 0 ? cursor.getString(numIdx) : "";
                    if (rawNum == null) continue;
                    String cleaned = rawNum.replaceAll("[^0-9+]", "");
                    if (cleaned.length() < 6) continue;
                    String dedupeKey = cleaned.replaceFirst("^\\+", "");
                    if (seenPhones.contains(dedupeKey)) continue;
                    seenPhones.add(dedupeKey);

                    String contactId = idIdx >= 0 ? cursor.getString(idIdx) : String.valueOf(list.length());
                    String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                    JSObject item = new JSObject();
                    item.put("id", contactId != null ? contactId : String.valueOf(list.length()));
                    item.put("name", (name != null && !name.trim().isEmpty()) ? name.trim() : rawNum.trim());
                    item.put("phone", rawNum.trim());
                    list.put(item);
                }
            }
        } catch (Exception e) {
            call.resolve(new JSObject()
                .put("granted", true)
                .put("contacts", list)
                .put("error", e.getMessage() != null ? e.getMessage() : "Contacts read error"));
            return;
        } finally {
            if (cursor != null) {
                try { cursor.close(); } catch (Exception ignored) {}
            }
        }

        call.resolve(new JSObject().put("granted", true).put("contacts", list));
    }

    @PluginMethod
    public void getCallLogEntries(PluginCall call) {
        Context context = getContext();
        boolean granted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG)
            == PackageManager.PERMISSION_GRANTED;
        if (!granted) {
            call.resolve(new JSObject().put("granted", false).put("entries", new JSArray()));
            return;
        }

        JSArray list = new JSArray();
        Cursor cursor = null;
        try {
            ContentResolver cr = context.getContentResolver();
            cursor = cr.query(
                CallLog.Calls.CONTENT_URI,
                new String[]{
                    CallLog.Calls._ID,
                    CallLog.Calls.NUMBER,
                    CallLog.Calls.CACHED_NAME,
                    CallLog.Calls.TYPE,
                    CallLog.Calls.DATE,
                    CallLog.Calls.DURATION
                },
                null,
                null,
                CallLog.Calls.DATE + " DESC"
            );
            if (cursor != null) {
                int idIdx = cursor.getColumnIndex(CallLog.Calls._ID);
                int numIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER);
                int nameIdx = cursor.getColumnIndex(CallLog.Calls.CACHED_NAME);
                int typeIdx = cursor.getColumnIndex(CallLog.Calls.TYPE);
                int dateIdx = cursor.getColumnIndex(CallLog.Calls.DATE);
                int durIdx = cursor.getColumnIndex(CallLog.Calls.DURATION);
                while (cursor.moveToNext() && list.length() < 120) {
                    String num = numIdx >= 0 ? cursor.getString(numIdx) : "";
                    if (num == null || num.trim().isEmpty()) continue;
                    String digits = num.replaceAll("[^0-9]", "");
                    if (digits.length() < 5) continue;

                    String entryId = idIdx >= 0 ? cursor.getString(idIdx) : String.valueOf(list.length());
                    String cachedName = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                    int callTypeInt = typeIdx >= 0 ? cursor.getInt(typeIdx) : CallLog.Calls.INCOMING_TYPE;
                    long callDate = dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L;
                    long duration = durIdx >= 0 ? cursor.getLong(durIdx) : 0L;

                    String callType = "incoming";
                    if (callTypeInt == CallLog.Calls.OUTGOING_TYPE) {
                        callType = "outgoing";
                    } else if (callTypeInt == CallLog.Calls.MISSED_TYPE) {
                        callType = "missed";
                    }

                    JSObject item = new JSObject();
                    item.put("id", entryId != null ? entryId : String.valueOf(list.length()));
                    item.put("name", (cachedName != null && !cachedName.trim().isEmpty()) ? cachedName.trim() : num.trim());
                    item.put("phone", num.trim());
                    item.put("type", callType);
                    item.put("date", callDate);
                    item.put("duration", duration);
                    list.put(item);
                }
            }
        } catch (Exception e) {
            call.resolve(new JSObject()
                .put("granted", true)
                .put("entries", list)
                .put("error", e.getMessage() != null ? e.getMessage() : "Call log read error"));
            return;
        } finally {
            if (cursor != null) {
                try { cursor.close(); } catch (Exception ignored) {}
            }
        }

        call.resolve(new JSObject().put("granted", true).put("entries", list));
    }

    @PluginMethod
    public void shareImageToWhatsApp(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String rawBase64 = call.getString("imageBase64", "");
        final String rawPhone = call.getString("phone", "");
        final String caption = call.getString("caption", "");

        if (rawBase64 == null || rawBase64.trim().isEmpty()) {
            call.resolve(new JSObject().put("success", false).put("error", "لا توجد صورة صالحة للإرسال."));
            return;
        }

        ioExecutor.execute(() -> {
            try {
                String trimmed = rawBase64.trim();
                boolean isJpeg = trimmed.startsWith("data:image/jpeg") || trimmed.startsWith("data:image/jpg");
                String ext = isJpeg ? ".jpg" : ".png";
                String mimeType = isJpeg ? "image/jpeg" : "image/png";
                String cleanBase64 = trimmed.replaceFirst("^data:image/[^;]+;base64,", "");
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
                if (bytes == null || bytes.length == 0) {
                    call.resolve(new JSObject().put("success", false).put("error", "تعذر تجهيز ملف الصورة."));
                    return;
                }

                File sharedDir = new File(context.getCacheDir(), "shared_gallery");
                if (!sharedDir.exists()) {
                    sharedDir.mkdirs();
                }
                // Clean old temp files
                File[] oldFiles = sharedDir.listFiles();
                if (oldFiles != null) {
                    long cutoff = System.currentTimeMillis() - 3600_000L;
                    for (File f : oldFiles) {
                        if (f != null && f.lastModified() < cutoff) {
                            try { f.delete(); } catch (Exception ignored) {}
                        }
                    }
                }

                File outFile = new File(sharedDir, "work_" + System.currentTimeMillis() + ext);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                Uri contentUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    outFile
                );

                String cleanPhone = normalizeWhatsAppPhoneNative(rawPhone);
                String targetPkg = findInstalledWhatsAppPackage(context);

                android.content.ClipData clipData = android.content.ClipData.newRawUri("image", contentUri);
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType(mimeType);
                sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                sendIntent.setClipData(clipData);
                if (caption != null && !caption.trim().isEmpty()) {
                    sendIntent.putExtra(Intent.EXTRA_TEXT, caption);
                    sendIntent.putExtra(Intent.EXTRA_SUBJECT, caption);
                }
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

                if (targetPkg != null) {
                    try {
                        context.grantUriPermission(targetPkg, contentUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    } catch (Exception ignored) {}
                    sendIntent.setPackage(targetPkg);
                    if (!cleanPhone.isEmpty()) {
                        sendIntent.putExtra("jid", cleanPhone + "@s.whatsapp.net");
                    }
                    try {
                        context.startActivity(sendIntent);
                        call.resolve(new JSObject().put("success", true).put("method", targetPkg));
                        return;
                    } catch (Exception ignored) {
                        // Fallback to chooser without direct package
                    }
                }

                Intent chooserBase = new Intent(Intent.ACTION_SEND)
                    .setType(mimeType)
                    .putExtra(Intent.EXTRA_STREAM, contentUri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooserBase.setClipData(clipData);
                if (caption != null && !caption.trim().isEmpty()) {
                    chooserBase.putExtra(Intent.EXTRA_TEXT, caption);
                    chooserBase.putExtra(Intent.EXTRA_SUBJECT, caption);
                }
                Intent chooser = Intent.createChooser(chooserBase, "إرسال الصورة عبر واتساب");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                context.startActivity(chooser);
                call.resolve(new JSObject().put("success", true).put("method", "chooser"));
            } catch (Exception e) {
                call.resolve(new JSObject()
                    .put("success", false)
                    .put("error", e.getMessage() != null ? e.getMessage() : "تعذر مشاركة الصورة عبر واتساب."));
            }
        });
    }

    @PluginMethod
    public void shareImagesToWhatsApp(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final JSArray rawArray = call.getArray("imagesBase64");
        final String rawPhone = call.getString("phone", "");
        final String caption = call.getString("caption", "");

        if (rawArray == null || rawArray.length() == 0) {
            call.resolve(new JSObject().put("success", false).put("error", "لا توجد صور صالحة للإرسال."));
            return;
        }

        ioExecutor.execute(() -> {
            try {
                File sharedDir = new File(context.getCacheDir(), "shared_gallery");
                if (!sharedDir.exists()) {
                    sharedDir.mkdirs();
                }
                File[] oldFiles = sharedDir.listFiles();
                if (oldFiles != null) {
                    long cutoff = System.currentTimeMillis() - 3600_000L;
                    for (File f : oldFiles) {
                        if (f != null && f.lastModified() < cutoff) {
                            try { f.delete(); } catch (Exception ignored) {}
                        }
                    }
                }

                java.util.ArrayList<Uri> contentUris = new java.util.ArrayList<>();
                boolean hasJpeg = false;
                boolean hasPng = false;
                long batchStamp = System.currentTimeMillis();

                for (int i = 0; i < rawArray.length(); i++) {
                    String rawBase64 = rawArray.optString(i, "");
                    if (rawBase64 == null || rawBase64.trim().isEmpty()) continue;
                    String trimmed = rawBase64.trim();
                    boolean isJpeg = trimmed.startsWith("data:image/jpeg") || trimmed.startsWith("data:image/jpg");
                    if (isJpeg) hasJpeg = true; else hasPng = true;
                    String ext = isJpeg ? ".jpg" : ".png";
                    String cleanBase64 = trimmed.replaceFirst("^data:image/[^;]+;base64,", "");
                    byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
                    if (bytes == null || bytes.length == 0) continue;

                    File outFile = new File(sharedDir, "work_" + batchStamp + "_" + i + ext);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }

                    Uri contentUri = FileProvider.getUriForFile(
                        context,
                        context.getPackageName() + ".fileprovider",
                        outFile
                    );
                    contentUris.add(contentUri);
                }

                if (contentUris.isEmpty()) {
                    call.resolve(new JSObject().put("success", false).put("error", "تعذر تجهيز ملفات الصور."));
                    return;
                }

                String mimeType = (hasJpeg && hasPng) ? "image/*" : (hasJpeg ? "image/jpeg" : "image/png");
                String cleanPhone = normalizeWhatsAppPhoneNative(rawPhone);
                String targetPkg = findInstalledWhatsAppPackage(context);

                android.content.ClipData clipData = android.content.ClipData.newRawUri("images", contentUris.get(0));
                for (int i = 1; i < contentUris.size(); i++) {
                    clipData.addItem(new android.content.ClipData.Item(contentUris.get(i)));
                }

                boolean isMultiple = contentUris.size() > 1;
                Intent sendIntent = new Intent(isMultiple ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
                sendIntent.setType(mimeType);
                sendIntent.setClipData(clipData);
                if (isMultiple) {
                    sendIntent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, contentUris);
                } else {
                    sendIntent.putExtra(Intent.EXTRA_STREAM, contentUris.get(0));
                }
                if (caption != null && !caption.trim().isEmpty()) {
                    sendIntent.putExtra(Intent.EXTRA_TEXT, caption);
                    sendIntent.putExtra(Intent.EXTRA_SUBJECT, caption);
                }
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

                if (targetPkg != null) {
                    for (Uri u : contentUris) {
                        try {
                            context.grantUriPermission(targetPkg, u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        } catch (Exception ignored) {}
                    }
                    sendIntent.setPackage(targetPkg);
                    if (!cleanPhone.isEmpty()) {
                        sendIntent.putExtra("jid", cleanPhone + "@s.whatsapp.net");
                    }
                    try {
                        context.startActivity(sendIntent);
                        call.resolve(new JSObject().put("success", true).put("method", targetPkg).put("count", contentUris.size()));
                        return;
                    } catch (Exception ignored) {
                        // Fallback to chooser
                    }
                }

                Intent chooserBase = new Intent(isMultiple ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND)
                    .setType(mimeType)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooserBase.setClipData(clipData);
                if (isMultiple) {
                    chooserBase.putParcelableArrayListExtra(Intent.EXTRA_STREAM, contentUris);
                } else {
                    chooserBase.putExtra(Intent.EXTRA_STREAM, contentUris.get(0));
                }
                if (caption != null && !caption.trim().isEmpty()) {
                    chooserBase.putExtra(Intent.EXTRA_TEXT, caption);
                    chooserBase.putExtra(Intent.EXTRA_SUBJECT, caption);
                }
                Intent chooser = Intent.createChooser(chooserBase, "إرسال الصور عبر واتساب");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                context.startActivity(chooser);
                call.resolve(new JSObject().put("success", true).put("method", "chooser").put("count", contentUris.size()));
            } catch (Exception e) {
                call.resolve(new JSObject()
                    .put("success", false)
                    .put("error", e.getMessage() != null ? e.getMessage() : "تعذر مشاركة الصور عبر واتساب."));
            }
        });
    }

    private static String findInstalledWhatsAppPackage(Context context) {
        PackageManager pm = context.getPackageManager();
        String[] waPackages = new String[]{ "com.whatsapp", "com.whatsapp.w4b" };
        for (String pkg : waPackages) {
            try {
                pm.getPackageInfo(pkg, 0);
                return pkg;
            } catch (Exception ignored) {}
        }
        return null;
    }

    private static String normalizeWhatsAppPhoneNative(String rawPhone) {
        if (rawPhone == null || rawPhone.trim().isEmpty()) return "";
        StringBuilder ascii = new StringBuilder();
        for (int i = 0; i < rawPhone.length(); i++) {
            char c = rawPhone.charAt(i);
            if (c >= '\u0660' && c <= '\u0669') {
                ascii.append((char) ('0' + (c - '\u0660')));
            } else if (c >= '\u06F0' && c <= '\u06F9') {
                ascii.append((char) ('0' + (c - '\u06F0')));
            } else if (c >= '0' && c <= '9') {
                ascii.append(c);
            }
        }
        String digits = ascii.toString();
        if (digits.startsWith("00")) digits = digits.substring(2);
        if (digits.length() == 11 && digits.startsWith("01")) {
            digits = "2" + digits;
        } else if (
            digits.length() == 10 &&
            (digits.startsWith("10") ||
             digits.startsWith("11") ||
             digits.startsWith("12") ||
             digits.startsWith("15"))
        ) {
            digits = "20" + digits;
        }
        return digits;
    }

    @PluginMethod
    public void openWhatsAppChat(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String rawPhone = call.getString("phone", "");
        final String text = call.getString("text", "");
        final String cleanPhone = normalizeWhatsAppPhoneNative(rawPhone);

        StringBuilder query = new StringBuilder();
        try {
            if (!cleanPhone.isEmpty()) {
                query.append("phone=").append(java.net.URLEncoder.encode(cleanPhone, "UTF-8"));
            }
            if (text != null && !text.isEmpty()) {
                if (query.length() > 0) query.append("&");
                String encodedText = java.net.URLEncoder.encode(text, "UTF-8").replace("+", "%20");
                query.append("text=").append(encodedText);
            }
        } catch (Exception ignored) {}

        String qStr = query.toString();
        String schemeUrl = qStr.isEmpty() ? "whatsapp://send" : "whatsapp://send?" + qStr;
        String webFallbackUrl = qStr.isEmpty() ? "https://api.whatsapp.com/send" : "https://api.whatsapp.com/send?" + qStr;

        String targetPkg = findInstalledWhatsAppPackage(context);
        if (targetPkg != null) {
            try {
                Intent waIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(schemeUrl));
                waIntent.setPackage(targetPkg);
                waIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(waIntent);
                call.resolve(new JSObject().put("opened", true).put("method", targetPkg));
                return;
            } catch (Exception ignored) {
                // Try generic scheme or web fallback below
            }
        }

        try {
            Intent genericIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(schemeUrl));
            genericIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(genericIntent);
            call.resolve(new JSObject().put("opened", true).put("method", "whatsapp_scheme"));
            return;
        } catch (Exception ignored) {}

        try {
            Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(webFallbackUrl));
            browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(browserIntent);
            call.resolve(new JSObject().put("opened", true).put("method", "api_whatsapp_fallback"));
        } catch (Exception e) {
            call.resolve(new JSObject()
                .put("opened", false)
                .put("error", e.getMessage() != null ? e.getMessage() : "تعذر فتح واتساب."));
        }
    }

    @PluginMethod
    public void saveImageToGallery(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String rawBase64 = call.getString("imageBase64", "");
        final String reqFileName = call.getString("fileName", "andrew_work_" + System.currentTimeMillis() + ".png");
        final String mimeType = call.getString("mimeType", "image/png");

        if (rawBase64 == null || rawBase64.trim().isEmpty()) {
            call.resolve(new JSObject().put("saved", false).put("error", "لا توجد بيانات صورة صالحة."));
            return;
        }

        final String safeFileName = (reqFileName != null && !reqFileName.trim().isEmpty())
            ? reqFileName.replaceAll("[\\\\/:*?\"<>|]", "_")
            : "andrew_work_" + System.currentTimeMillis() + ".png";
        final String safeMime = ("image/jpeg".equalsIgnoreCase(mimeType) || "image/jpg".equalsIgnoreCase(mimeType))
            ? "image/jpeg"
            : "image/png";

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            if (getActivity() != null) {
                ActivityCompat.requestPermissions(
                    getActivity(),
                    new String[]{ Manifest.permission.WRITE_EXTERNAL_STORAGE, Manifest.permission.READ_EXTERNAL_STORAGE },
                    44099
                );
            }
            call.resolve(new JSObject()
                .put("saved", false)
                .put("permissionMissing", true)
                .put("error", "يرجى منح إذن التخزين لحفظ الصورة في معرض الجهاز."));
            return;
        }

        ioExecutor.execute(() -> {
            Uri insertedUri = null;
            ContentResolver resolver = context.getContentResolver();
            try {
                String cleanBase64 = rawBase64.trim().replaceFirst("^data:image/[^;]+;base64,", "");
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
                if (bytes == null || bytes.length == 0) {
                    call.resolve(new JSObject().put("saved", false).put("error", "تعذر فك ترميز الصورة."));
                    return;
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.DISPLAY_NAME, safeFileName);
                    values.put(MediaStore.Images.Media.MIME_TYPE, safeMime);
                    values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/AndrewTailor");
                    values.put(MediaStore.Images.Media.IS_PENDING, 1);

                    insertedUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                    if (insertedUri == null) {
                        call.resolve(new JSObject().put("saved", false).put("error", "تعذر إنشاء ملف في معرض الصور."));
                        return;
                    }

                    try (OutputStream out = resolver.openOutputStream(insertedUri)) {
                        if (out == null) {
                            resolver.delete(insertedUri, null, null);
                            call.resolve(new JSObject().put("saved", false).put("error", "تعذر فتح مسار الحفظ في المعرض."));
                            return;
                        }
                        out.write(bytes);
                        out.flush();
                    }

                    ContentValues doneValues = new ContentValues();
                    doneValues.put(MediaStore.Images.Media.IS_PENDING, 0);
                    resolver.update(insertedUri, doneValues, null, null);

                    call.resolve(new JSObject()
                        .put("saved", true)
                        .put("uri", insertedUri.toString())
                        .put("album", "Pictures/AndrewTailor"));
                    return;
                }

                File picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
                File appAlbumDir = new File(picturesDir, "AndrewTailor");
                if (!appAlbumDir.exists()) {
                    appAlbumDir.mkdirs();
                }
                File outFile = new File(appAlbumDir, safeFileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                MediaScannerConnection.scanFile(
                    context,
                    new String[]{ outFile.getAbsolutePath() },
                    new String[]{ safeMime },
                    null
                );

                call.resolve(new JSObject()
                    .put("saved", true)
                    .put("uri", Uri.fromFile(outFile).toString())
                    .put("album", "Pictures/AndrewTailor"));
            } catch (Exception e) {
                if (insertedUri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    try {
                        resolver.delete(insertedUri, null, null);
                    } catch (Exception ignored) {}
                }
                call.resolve(new JSObject()
                    .put("saved", false)
                    .put("error", e.getMessage() != null ? e.getMessage() : "تعذر حفظ الصورة في المعرض."));
            }
        });
    }

    @PluginMethod
    public void getStoredCloudCredentials(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            BackgroundCloudSyncService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        JSObject ret = new JSObject();
        try {
            String credsRaw = prefs.getString("credentials_json", null);
            String configRaw = prefs.getString("config_json", null);
            boolean configConnected = false;
            if (configRaw != null && !configRaw.trim().isEmpty()) {
                try {
                    JSONObject cfg = new JSONObject(configRaw);
                    configConnected = cfg.optBoolean("isConnected", false);
                } catch (Exception ignored) {}
            }

            boolean hasNativeAccount = false;
            String nativeEmail = "";
            try {
                Class<?> signInClass = Class.forName("com.google.android.gms.auth.api.signin.GoogleSignIn");
                Method getLast = signInClass.getMethod("getLastSignedInAccount", Context.class);
                Object accountObj = getLast.invoke(null, context);
                if (accountObj != null) {
                    hasNativeAccount = true;
                    try {
                        Object emailObj = accountObj.getClass().getMethod("getEmail").invoke(accountObj);
                        if (emailObj instanceof String && !((String) emailObj).trim().isEmpty()) {
                            nativeEmail = ((String) emailObj).trim();
                        }
                    } catch (Throwable ignored) {}
                    if (nativeEmail.isEmpty()) {
                        try {
                            Object androidAcc = accountObj.getClass().getMethod("getAccount").invoke(accountObj);
                            if (androidAcc instanceof Account && ((Account) androidAcc).name != null) {
                                nativeEmail = ((Account) androidAcc).name.trim();
                            }
                        } catch (Throwable ignored) {}
                    }
                }
            } catch (Throwable ignored) {}

            if (credsRaw == null || credsRaw.trim().isEmpty()) {
                ret.put("hasCredentials", false);
                ret.put("hasNativeAccount", hasNativeAccount);
                ret.put("isConnected", configConnected || hasNativeAccount);
                ret.put("email", nativeEmail);
                call.resolve(ret);
                return;
            }
            JSONObject creds = new JSONObject(credsRaw);
            String accessToken = creds.optString("accessToken", "");
            String refreshToken = creds.optString("refreshToken", "");
            long expiresAt = creds.optLong("expiresAt", 0L);
            String clientId = creds.optString("clientId", "");
            String clientSecret = creds.optString("clientSecret", "");
            String proxyUrl = creds.optString("proxyUrl", "");
            String savedEmail = creds.optString("email", "").trim();
            String effectiveEmail = !savedEmail.isEmpty() ? savedEmail : nativeEmail;
            boolean hasAny = !accessToken.isEmpty() || !refreshToken.isEmpty();
            boolean permFlag = creds.optBoolean("permanentlyConnected", false) || configConnected;
            ret.put("hasCredentials", hasAny);
            ret.put("hasNativeAccount", hasNativeAccount);
            ret.put("permanentlyConnected", permFlag || hasAny || hasNativeAccount);
            ret.put("isConnected", configConnected || hasAny || hasNativeAccount || permFlag);
            ret.put("accessToken", accessToken);
            ret.put("refreshToken", refreshToken);
            ret.put("expiresAt", expiresAt);
            ret.put("clientId", clientId);
            ret.put("clientSecret", clientSecret);
            ret.put("proxyUrl", proxyUrl);
            ret.put("email", effectiveEmail);
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("hasCredentials", false);
            ret.put("hasNativeAccount", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "read_failed");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void getNativeGoogleDriveToken(PluginCall call) {
        final Context context = getContext();
        final boolean forceRefresh = call.getBoolean("forceRefresh", false);
        final String requestedOldToken = call.getString("oldToken", "");
        final String requestedEmail = call.getString("email", "");
        ioExecutor.execute(() -> {
            SharedPreferences prefs = context.getSharedPreferences(
                BackgroundCloudSyncService.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String oldToken = requestedOldToken != null ? requestedOldToken.trim() : "";
            JSONObject savedCreds = new JSONObject();
            try {
                String existingRaw = prefs.getString("credentials_json", null);
                if (existingRaw != null && !existingRaw.trim().isEmpty()) {
                    savedCreds = new JSONObject(existingRaw);
                }
            } catch (Exception ignored) {}
            if (oldToken.isEmpty()) {
                oldToken = savedCreds.optString("accessToken", "").trim();
            }

            try {
                Class<?> signInClass = Class.forName("com.google.android.gms.auth.api.signin.GoogleSignIn");
                Method getLast = signInClass.getMethod("getLastSignedInAccount", Context.class);
                Object accountObj = getLast.invoke(null, context);

                // If Android cold restart cleared the cached in-process account, attempt multi-tier silentSignIn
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
                            android.util.Log.d("BackgroundNotifPlugin", "silentSignIn tier " + tier + " unavailable: " + silentErr.getMessage());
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

                // Cold-start fallback: reconstruct Account directly from saved Google email
                // so GoogleAuthUtil silently mints fresh tokens even when GoogleSignIn cache is empty.
                if (account == null) {
                    String fallbackEmail = (requestedEmail != null && !requestedEmail.trim().isEmpty())
                        ? requestedEmail.trim()
                        : savedCreds.optString("email", "").trim();
                    if (!fallbackEmail.isEmpty() && fallbackEmail.contains("@")) {
                        account = new Account(fallbackEmail, "com.google");
                    }
                }

                if (account == null) {
                    call.resolve(new JSObject()
                        .put("token", "")
                        .put("needsRecovery", false)
                        .put("error", "no_signed_in_account"));
                    return;
                }

                Class<?> authUtilClass = Class.forName("com.google.android.gms.auth.GoogleAuthUtil");
                Method clearToken = authUtilClass.getMethod("clearToken", Context.class, String.class);
                Method getToken = authUtilClass.getMethod("getToken", Context.class, Account.class, String.class);

                if (forceRefresh && !oldToken.isEmpty()) {
                    try {
                        clearToken.invoke(null, context, oldToken);
                    } catch (Exception ignored) {}
                }

                String[] scopesToTry = new String[] {
                    "oauth2:https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile",
                    "oauth2:https://www.googleapis.com/auth/drive.file"
                };

                boolean needsRecovery = false;
                String lastError = "";
                for (String scope : scopesToTry) {
                    try {
                        Object freshToken = getToken.invoke(null, context, account, scope);
                        if (freshToken instanceof String && !((String) freshToken).isEmpty()) {
                            String tok = (String) freshToken;
                            // If forceRefresh was requested with no known oldToken and Play Services returned a cached token, clear once and re-mint
                            if (forceRefresh && oldToken.isEmpty() && !tok.isEmpty()) {
                                try {
                                    clearToken.invoke(null, context, tok);
                                    Object reminted = getToken.invoke(null, context, account, scope);
                                    if (reminted instanceof String && !((String) reminted).isEmpty()) {
                                        tok = (String) reminted;
                                    }
                                } catch (Exception ignored) {}
                            }

                            long newExpiresAt = System.currentTimeMillis() + 50L * 60L * 1000L;
                            String accountEmail = account.name != null ? account.name.trim() : "";
                            try {
                                savedCreds.put("accessToken", tok);
                                savedCreds.put("expiresAt", newExpiresAt);
                                savedCreds.put("permanentlyConnected", true);
                                if (!accountEmail.isEmpty()) {
                                    savedCreds.put("email", accountEmail);
                                }
                                SharedPreferences.Editor ed = prefs.edit()
                                    .putString("credentials_json", savedCreds.toString())
                                    .putInt("session_retry_count", 0);
                                try {
                                    String cfgRaw = prefs.getString("config_json", null);
                                    JSONObject cfg = (cfgRaw != null && !cfgRaw.trim().isEmpty())
                                        ? new JSONObject(cfgRaw)
                                        : new JSONObject();
                                    cfg.put("isConnected", true);
                                    ed.putString("config_json", cfg.toString());
                                } catch (Exception ignored) {}
                                ed.commit();
                            } catch (Exception ignored) {}

                            JSObject okRet = new JSObject()
                                .put("token", tok)
                                .put("expiresAt", newExpiresAt)
                                .put("scope", scope)
                                .put("needsRecovery", false);
                            if (!accountEmail.isEmpty()) {
                                okRet.put("email", accountEmail);
                            }
                            call.resolve(okRet);
                            return;
                        }
                    } catch (InvocationTargetException ite) {
                        Throwable cause = ite.getCause();
                        if (cause != null) {
                            String causeName = cause.getClass().getSimpleName();
                            lastError = causeName + (cause.getMessage() != null ? ": " + cause.getMessage() : "");
                            if (causeName.contains("UserRecoverableAuthException")) {
                                needsRecovery = true;
                            }
                        }
                    } catch (Throwable inner) {
                        lastError = inner.getMessage() != null ? inner.getMessage() : inner.getClass().getSimpleName();
                    }
                }

                call.resolve(new JSObject()
                    .put("token", "")
                    .put("needsRecovery", needsRecovery)
                    .put("error", lastError));
            } catch (Throwable t) {
                call.resolve(new JSObject()
                    .put("token", "")
                    .put("needsRecovery", false)
                    .put("error", t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName()));
            }
        });
    }

    @PluginMethod
    public void getInstalledAppVersion(PluginCall call) {
        try {
            Context context = getContext().getApplicationContext();
            PackageManager pm = context.getPackageManager();
            PackageInfo pInfo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.getPackageInfo(context.getPackageName(), PackageManager.PackageInfoFlags.of(0))
                : pm.getPackageInfo(context.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pInfo.getLongVersionCode()
                : pInfo.versionCode;
            boolean canRequestPackageInstalls = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                || pm.canRequestPackageInstalls();
            call.resolve(new JSObject()
                .put("versionName", pInfo.versionName != null ? pInfo.versionName : "")
                .put("versionCode", versionCode)
                .put("packageName", context.getPackageName())
                .put("canRequestPackageInstalls", canRequestPackageInstalls));
        } catch (Exception e) {
            call.resolve(new JSObject()
                .put("versionName", "")
                .put("versionCode", 0)
                .put("canRequestPackageInstalls", false)
                .put("error", e.getMessage() != null ? e.getMessage() : "unknown"));
        }
    }

    private File ensureApkInsideProviderDir(Context context, File sourceFile, String preferredName) throws IOException {
        File apkDir = new File(context.getCacheDir(), "apk_updates");
        if (!apkDir.exists()) {
            apkDir.mkdirs();
        }
        String cacheRoot = context.getCacheDir().getCanonicalPath();
        String filesRoot = context.getFilesDir().getCanonicalPath();
        String srcCanon = sourceFile.getCanonicalPath();
        if (srcCanon.startsWith(cacheRoot) || srcCanon.startsWith(filesRoot)) {
            return sourceFile;
        }
        String safeName = (preferredName != null && !preferredName.trim().isEmpty())
            ? preferredName.replaceAll("[\\\\/:*?\"<>|]", "_")
            : "Andrew-Tailor-Update.apk";
        if (!safeName.toLowerCase(Locale.ROOT).endsWith(".apk")) {
            safeName = safeName + ".apk";
        }
        File destFile = new File(apkDir, safeName);
        try (InputStream in = new BufferedInputStream(new FileInputStream(sourceFile));
             OutputStream out = new FileOutputStream(destFile)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
        return destFile;
    }

    private JSObject launchAndroidApkInstaller(Context context, File rawApkFile, String preferredName) {
        try {
            if (rawApkFile == null || !rawApkFile.exists() || rawApkFile.length() < 1024) {
                return new JSObject()
                    .put("launched", false)
                    .put("needsPermission", false)
                    .put("error", "ملف التثبيت APK غير موجود أو غير مكتمل.");
            }
            File providerFile = ensureApkInsideProviderDir(context, rawApkFile, preferredName);
            PackageManager pm = context.getPackageManager();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !pm.canRequestPackageInstalls()) {
                Intent settingsIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName())
                );
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (getActivity() != null) {
                    getActivity().startActivity(settingsIntent);
                } else {
                    context.startActivity(settingsIntent);
                }
                return new JSObject()
                    .put("launched", false)
                    .put("needsPermission", true)
                    .put("apkPath", providerFile.getAbsolutePath())
                    .put("message", "يرجى تفعيل «السماح بتثبيت التطبيقات من هذا المصدر» ثم الضغط على تثبيت مرة أخرى.");
            }

            Uri contentUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                providerFile
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            installIntent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
            installIntent.putExtra(Intent.EXTRA_RETURN_RESULT, false);
            if (getActivity() != null) {
                getActivity().startActivity(installIntent);
            } else {
                context.startActivity(installIntent);
            }
            return new JSObject()
                .put("launched", true)
                .put("needsPermission", false)
                .put("apkPath", providerFile.getAbsolutePath())
                .put("sizeBytes", providerFile.length());
        } catch (Exception e) {
            return new JSObject()
                .put("launched", false)
                .put("needsPermission", false)
                .put("error", e.getMessage() != null ? e.getMessage() : "تعذر فتح مثبّت نظام أندرويد.");
        }
    }

    @PluginMethod
    public void installApkFile(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String rawUri = call.getString("fileUri", "");
        final String rawPath = call.getString("filePath", "");
        final String preferredName = call.getString("fileName", "Andrew-Tailor-Update.apk");

        ioExecutor.execute(() -> {
            try {
                String resolvedPath = "";
                if (rawUri != null && !rawUri.trim().isEmpty()) {
                    Uri parsed = Uri.parse(rawUri.trim());
                    resolvedPath = "file".equalsIgnoreCase(parsed.getScheme()) && parsed.getPath() != null
                        ? parsed.getPath()
                        : rawUri.trim();
                } else if (rawPath != null && !rawPath.trim().isEmpty()) {
                    resolvedPath = rawPath.trim();
                }

                if (resolvedPath == null || resolvedPath.isEmpty()) {
                    call.resolve(new JSObject()
                        .put("launched", false)
                        .put("needsPermission", false)
                        .put("error", "مسار ملف APK غير محدد."));
                    return;
                }

                File targetFile = new File(resolvedPath);
                JSObject result = launchAndroidApkInstaller(context, targetFile, preferredName);
                call.resolve(result);
            } catch (Exception e) {
                call.resolve(new JSObject()
                    .put("launched", false)
                    .put("needsPermission", false)
                    .put("error", e.getMessage() != null ? e.getMessage() : "تعذر تجهيز ملف APK للتثبيت."));
            }
        });
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String downloadUrl = call.getString("url", "");
        final String token = call.getString("token", "");
        final String acceptHeader = call.getString("accept", "application/octet-stream");
        final String reqFileName = call.getString("fileName", "Andrew-Tailor-Update.apk");

        if (downloadUrl == null || downloadUrl.trim().isEmpty()) {
            call.resolve(new JSObject()
                .put("launched", false)
                .put("error", "رابط تنزيل APK غير متوفر."));
            return;
        }

        ioExecutor.execute(() -> {
            HttpURLConnection conn = null;
            File outFile = null;
            try {
                File apkDir = new File(context.getCacheDir(), "apk_updates");
                if (!apkDir.exists()) {
                    apkDir.mkdirs();
                }
                File[] oldFiles = apkDir.listFiles();
                if (oldFiles != null) {
                    long cutoff = System.currentTimeMillis() - 3600_000L;
                    for (File f : oldFiles) {
                        if (f != null && f.lastModified() < cutoff) {
                            try { f.delete(); } catch (Exception ignored) {}
                        }
                    }
                }

                String safeName = (reqFileName != null && !reqFileName.trim().isEmpty())
                    ? reqFileName.replaceAll("[\\\\/:*?\"<>|]", "_")
                    : "Andrew-Tailor-Update.apk";
                if (!safeName.toLowerCase(Locale.ROOT).endsWith(".apk")) {
                    safeName = safeName + ".apk";
                }
                outFile = new File(apkDir, safeName);
                File tempFile = new File(apkDir, safeName + ".part");
                if (tempFile.exists()) {
                    try { tempFile.delete(); } catch (Exception ignored) {}
                }

                String currentUrl = downloadUrl.trim();
                boolean includeAuth = token != null && !token.trim().isEmpty();
                int redirects = 0;

                while (redirects <= 6) {
                    URL parsedUrl = new URL(currentUrl);
                    conn = (HttpURLConnection) parsedUrl.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(120000);
                    conn.setRequestMethod("GET");
                    conn.setRequestProperty("User-Agent", "Andrew-Tailor-App");
                    if (acceptHeader != null && !acceptHeader.trim().isEmpty()) {
                        conn.setRequestProperty("Accept", acceptHeader.trim());
                    }
                    if (includeAuth) {
                        conn.setRequestProperty("Authorization", "Bearer " + token.trim());
                    }

                    int status = conn.getResponseCode();
                    if (status >= 300 && status < 400) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (loc == null || loc.trim().isEmpty()) {
                            call.resolve(new JSObject()
                                .put("launched", false)
                                .put("error", "إعادة توجيه فارغة من خادم التنزيل."));
                            return;
                        }
                        URL nextUrl = new URL(parsedUrl, loc.trim());
                        if (!parsedUrl.getHost().equalsIgnoreCase(nextUrl.getHost())) {
                            includeAuth = false;
                        }
                        currentUrl = nextUrl.toString();
                        redirects++;
                        continue;
                    }

                    if (status < 200 || status >= 300) {
                        call.resolve(new JSObject()
                            .put("launched", false)
                            .put("httpStatus", status)
                            .put("error", "فشل تنزيل ملف APK (HTTP " + status + ")."));
                        return;
                    }

                    String ct = conn.getContentType() != null ? conn.getContentType().toLowerCase(Locale.ROOT) : "";
                    if (ct.contains("text/html")) {
                        call.resolve(new JSObject()
                            .put("launched", false)
                            .put("error", "أعاد الخادم صفحة HTML بدلاً من ملف APK."));
                        return;
                    }

                    long written = 0L;
                    try (InputStream in = new BufferedInputStream(conn.getInputStream());
                         FileOutputStream fos = new FileOutputStream(tempFile)) {
                        byte[] buf = new byte[32768];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                            written += n;
                        }
                        fos.flush();
                    }

                    if (written < 10240L) {
                        try { tempFile.delete(); } catch (Exception ignored) {}
                        call.resolve(new JSObject()
                            .put("launched", false)
                            .put("error", "حجم ملف APK المنزل صغير جداً أو غير مكتمل."));
                        return;
                    }

                    if (outFile.exists()) {
                        try { outFile.delete(); } catch (Exception ignored) {}
                    }
                    if (!tempFile.renameTo(outFile)) {
                        try (InputStream inCopy = new BufferedInputStream(new FileInputStream(tempFile));
                             OutputStream outCopy = new FileOutputStream(outFile)) {
                            byte[] buf = new byte[32768];
                            int n;
                            while ((n = inCopy.read(buf)) != -1) {
                                outCopy.write(buf, 0, n);
                            }
                            outCopy.flush();
                        }
                        try { tempFile.delete(); } catch (Exception ignored) {}
                    }

                    JSObject launchRes = launchAndroidApkInstaller(context, outFile, safeName);
                    launchRes.put("fileName", safeName);
                    launchRes.put("sizeBytes", outFile.length());
                    call.resolve(launchRes);
                    return;
                }

                call.resolve(new JSObject()
                    .put("launched", false)
                    .put("error", "تجاوز عدد التحويلات المسموح أثناء تنزيل ملف APK."));
            } catch (Exception e) {
                call.resolve(new JSObject()
                    .put("launched", false)
                    .put("error", e.getMessage() != null ? e.getMessage() : "تعذر تنزيل أو تثبيت ملف APK."));
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Exception ignored) {}
                }
            }
        });
    }

    private JSObject buildBiometricCapabilitiesObject(Context context) {
        JSObject out = new JSObject();
        PackageManager pm = context.getPackageManager();
        boolean hasFaceHw = false;
        boolean hasFingerprintHw = false;
        boolean hasIrisHw = false;

        try {
            hasFingerprintHw = pm.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
        } catch (Exception ignored) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                hasFaceHw = pm.hasSystemFeature(PackageManager.FEATURE_FACE);
            } catch (Exception ignored) {}
            try {
                hasIrisHw = pm.hasSystemFeature(PackageManager.FEATURE_IRIS);
            } catch (Exception ignored) {}
        } else {
            try {
                hasFaceHw = pm.hasSystemFeature("android.hardware.biometrics.face");
            } catch (Exception ignored) {}
        }

        boolean deviceSecure = false;
        try {
            KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    deviceSecure = km.isDeviceSecure();
                } else {
                    deviceSecure = km.isKeyguardSecure();
                }
            }
        } catch (Exception ignored) {}

        int strongStatus = BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE;
        int weakStatus = BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE;
        try {
            BiometricManager bm = BiometricManager.from(context);
            strongStatus = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
            weakStatus = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK);
        } catch (Exception ignored) {}

        boolean strongAvailable = strongStatus == BiometricManager.BIOMETRIC_SUCCESS;
        boolean weakAvailable = weakStatus == BiometricManager.BIOMETRIC_SUCCESS;
        boolean isAvailable = strongAvailable || weakAvailable;
        boolean notEnrolled =
            !isAvailable &&
            (weakStatus == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED ||
                strongStatus == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED);
        boolean hwUnavailable =
            !isAvailable &&
            !notEnrolled &&
            (weakStatus == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE ||
                weakStatus == BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE ||
                weakStatus == BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED);
        boolean securityUpdateRequired =
            !isAvailable &&
            (weakStatus == BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED ||
                strongStatus == BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED);

        // Class 2 Face Unlock is included in BIOMETRIC_WEAK on Android OEMs (Samsung, Xiaomi, Oppo, etc.)
        boolean effectiveHasFace = hasFaceHw || hasIrisHw || (weakAvailable && !strongAvailable);
        boolean effectiveHasFingerprint = hasFingerprintHw || strongAvailable;
        if (!hasFaceHw && !hasFingerprintHw && !hasIrisHw && isAvailable) {
            effectiveHasFingerprint = true;
            effectiveHasFace = weakAvailable;
        }

        boolean weakFaceOnlyMode = weakAvailable && (hasFaceHw || hasIrisHw || !strongAvailable);

        out.put("isAvailable", isAvailable);
        out.put("strongAvailable", strongAvailable);
        out.put("weakAvailable", weakAvailable);
        out.put("strongStatus", strongStatus);
        out.put("weakStatus", weakStatus);
        out.put("hasFace", effectiveHasFace);
        out.put("hasFingerprint", effectiveHasFingerprint);
        out.put("hasIris", hasIrisHw);
        out.put("hasFaceHardware", hasFaceHw);
        out.put("hasFingerprintHardware", hasFingerprintHw);
        out.put("weakFaceOnlyMode", weakFaceOnlyMode);
        out.put("deviceSecure", deviceSecure);
        out.put("notEnrolled", notEnrolled);
        out.put("hardwareUnavailable", hwUnavailable);
        out.put("securityUpdateRequired", securityUpdateRequired);
        out.put("sdkInt", Build.VERSION.SDK_INT);
        return out;
    }

    @PluginMethod
    public void getBiometricCapabilities(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.resolve(new JSObject().put("isAvailable", false).put("error", "تعذر الوصول إلى سياق التطبيق."));
                return;
            }
            call.resolve(buildBiometricCapabilitiesObject(context));
        } catch (Exception e) {
            call.resolve(new JSObject()
                .put("isAvailable", false)
                .put("error", e.getMessage() != null ? e.getMessage() : "تعذر فحص مستشعر البصمة."));
        }
    }

    @PluginMethod
    public void verifyBiometric(PluginCall call) {
        Activity rawActivity = getActivity();
        Context context = getContext();
        if (rawActivity == null || context == null || !(rawActivity instanceof FragmentActivity)) {
            call.resolve(new JSObject()
                .put("success", false)
                .put("hardwareUnavailable", true)
                .put("error", "تعذر فتح نافذة المصادقة الحيوية حالياً."));
            return;
        }

        final FragmentActivity activity = (FragmentActivity) rawActivity;
        final String mode = call.getString("mode", "both");
        final String title = call.getString("title", "التحقق من الهوية");
        final String subtitle = call.getString("subtitle", "");
        final String description = call.getString("description", "");
        final String negativeText = call.getString("negativeButtonText", "إلغاء");
        final boolean requestConfirmation = call.getBoolean("confirmationRequired", false);

        final JSObject caps = buildBiometricCapabilitiesObject(context);
        final boolean strongAvailable = caps.optBoolean("strongAvailable", false);
        final boolean weakAvailable = caps.optBoolean("weakAvailable", false);
        final boolean isAvailable = caps.optBoolean("isAvailable", false);
        final boolean notEnrolled = caps.optBoolean("notEnrolled", false);

        if (!isAvailable) {
            call.resolve(new JSObject()
                .put("success", false)
                .put("notEnrolled", notEnrolled)
                .put("hardwareUnavailable", !notEnrolled)
                .put("error", notEnrolled
                    ? "لم يتم تسجيل بصمة وجه أو إصبع في إعدادات الهاتف بعد."
                    : "المصادقة الحيوية غير متاحة حالياً على هذا الجهاز."));
            return;
        }

        // CRITICAL FIX: Android 2D Face Unlock on most OEMs (Samsung/Xiaomi/Oppo/Realme/Vivo)
        // is Class 2 (BIOMETRIC_WEAK). Using BIOMETRIC_STRONG silently excludes Face Unlock and
        // only triggers Fingerprint! For "face" and "both", ALWAYS allow BIOMETRIC_WEAK and
        // disable explicit confirmation tap so Face Unlock works seamlessly.
        final int authenticators;
        final boolean allowNoConfirmation;
        if ("fingerprint".equals(mode)) {
            if (strongAvailable) {
                authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG;
                allowNoConfirmation = true;
            } else {
                authenticators = BiometricManager.Authenticators.BIOMETRIC_WEAK;
                allowNoConfirmation = !requestConfirmation;
            }
        } else {
            // "face" or "both"
            if (weakAvailable) {
                authenticators = BiometricManager.Authenticators.BIOMETRIC_WEAK;
            } else {
                authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG;
            }
            allowNoConfirmation = !requestConfirmation;
        }

        final String usedLevel = authenticators == BiometricManager.Authenticators.BIOMETRIC_WEAK
            ? "BIOMETRIC_WEAK"
            : "BIOMETRIC_STRONG";

        activity.runOnUiThread(() -> {
            final java.util.concurrent.atomic.AtomicBoolean settled =
                new java.util.concurrent.atomic.AtomicBoolean(false);
            try {
                java.util.concurrent.Executor executor = ContextCompat.getMainExecutor(activity);
                BiometricPrompt biometricPrompt = new BiometricPrompt(
                    activity,
                    executor,
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                            super.onAuthenticationSucceeded(result);
                            if (settled.compareAndSet(false, true)) {
                                JSObject res = new JSObject()
                                    .put("success", true)
                                    .put("modeUsed", mode)
                                    .put("authenticatorLevel", usedLevel)
                                    .put("authenticationType", result.getAuthenticationType());
                                call.resolve(res);
                            }
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            super.onAuthenticationError(errorCode, errString);
                            if (settled.compareAndSet(false, true)) {
                                boolean cancelled =
                                    errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                                    errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                                    errorCode == BiometricPrompt.ERROR_CANCELED;
                                boolean lockout =
                                    errorCode == BiometricPrompt.ERROR_LOCKOUT ||
                                    errorCode == BiometricPrompt.ERROR_LOCKOUT_PERMANENT;
                                boolean noBio =
                                    errorCode == BiometricPrompt.ERROR_NO_BIOMETRICS ||
                                    errorCode == BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL;
                                boolean hwUnavail =
                                    errorCode == BiometricPrompt.ERROR_HW_UNAVAILABLE ||
                                    errorCode == BiometricPrompt.ERROR_HW_NOT_PRESENT;

                                String message;
                                if (cancelled) {
                                    message = "تم إلغاء التحقق الحيوي.";
                                } else if (errorCode == BiometricPrompt.ERROR_LOCKOUT_PERMANENT) {
                                    message = "تم قفل البصمة مؤقتاً لكثرة المحاولات. استخدم رمز القفل (PIN) لفتح التطبيق.";
                                } else if (errorCode == BiometricPrompt.ERROR_LOCKOUT) {
                                    message = "محاولات كثيرة فاشلة. انتظر 30 ثانية ثم أعد المحاولة أو استخدم رمز PIN.";
                                } else if (noBio) {
                                    message = "لم يتم تسجيل بصمة وجه أو إصبع في إعدادات الهاتف.";
                                } else if (hwUnavail) {
                                    message = "مستشعر البصمة أو الوجه غير متاح حالياً.";
                                } else {
                                    message = errString != null && errString.length() > 0
                                        ? errString.toString()
                                        : "تعذر التحقق الحيوي.";
                                }

                                call.resolve(new JSObject()
                                    .put("success", false)
                                    .put("cancelled", cancelled)
                                    .put("lockout", lockout)
                                    .put("notEnrolled", noBio)
                                    .put("hardwareUnavailable", hwUnavail)
                                    .put("errorCode", errorCode)
                                    .put("modeUsed", mode)
                                    .put("authenticatorLevel", usedLevel)
                                    .put("error", message));
                            }
                        }

                        @Override
                        public void onAuthenticationFailed() {
                            super.onAuthenticationFailed();
                            // Let BiometricPrompt stay open for retries until success, cancel, or lockout.
                        }
                    }
                );

                BiometricPrompt.PromptInfo.Builder promptBuilder = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title != null && !title.isEmpty() ? title : "التحقق من الهوية")
                    .setNegativeButtonText(negativeText != null && !negativeText.isEmpty() ? negativeText : "إلغاء")
                    .setAllowedAuthenticators(authenticators);

                if (subtitle != null && !subtitle.isEmpty()) {
                    promptBuilder.setSubtitle(subtitle);
                }
                if (description != null && !description.isEmpty()) {
                    promptBuilder.setDescription(description);
                }
                if (allowNoConfirmation) {
                    promptBuilder.setConfirmationRequired(false);
                }

                biometricPrompt.authenticate(promptBuilder.build());
            } catch (Exception e) {
                if (settled.compareAndSet(false, true)) {
                    call.resolve(new JSObject()
                        .put("success", false)
                        .put("modeUsed", mode)
                        .put("error", e.getMessage() != null ? e.getMessage() : "تعذر تشغيل مستشعر البصمة أو الوجه."));
                }
            }
        });
    }

    @PluginMethod
    public void openSecuritySettings(PluginCall call) {
        Activity activity = getActivity();
        Context context = getContext();
        if (context == null) {
            call.resolve(new JSObject().put("opened", false));
            return;
        }
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                intent = new Intent(Settings.ACTION_BIOMETRIC_ENROLL);
                intent.putExtra(
                    Settings.EXTRA_BIOMETRIC_AUTHENTICATORS_ALLOWED,
                    BiometricManager.Authenticators.BIOMETRIC_WEAK
                );
            } else {
                intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (activity != null) {
                activity.startActivity(intent);
            } else {
                context.startActivity(intent);
            }
            call.resolve(new JSObject().put("opened", true));
        } catch (Exception firstErr) {
            try {
                Intent fallback = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (activity != null) {
                    activity.startActivity(fallback);
                } else {
                    context.startActivity(fallback);
                }
                call.resolve(new JSObject().put("opened", true));
            } catch (Exception secondErr) {
                call.resolve(new JSObject()
                    .put("opened", false)
                    .put("error", secondErr.getMessage() != null ? secondErr.getMessage() : "تعذر فتح إعدادات الأمان."));
            }
        }
    }
}
