package com.andrew.tailorapp;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintJob;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.exifinterface.media.ExifInterface;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {

    public static final String PREFS_SHARE_QUEUE = "AndrewShareQueue";
    public static final String KEY_PENDING_SHARE = "pending_share";
    public static final String PREFS_SHORTCUT_QUEUE = "AndrewShortcutQueue";
    public static final String KEY_PENDING_SHORTCUT = "pending_shortcut";

    private final ExecutorService shareExecutor = Executors.newSingleThreadExecutor();
    private WebView activePrintWebView = null;
    private PrintJob activePrintJob = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BackgroundNotificationPlugin.class);
        super.onCreate(savedInstanceState);

        // Apply persisted splash background color to native window & system bars immediately
        BackgroundNotificationPlugin.applySavedBrandWindowColors(this);

        // Register JavaScript Interface for native printing when WebView bridge is available
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.getSettings().setSaveFormData(false);
            // Prevent Android WebView from showing its oversized grey default play-button poster on <video> elements
            webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public Bitmap getDefaultVideoPoster() {
                    return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
                }
            });
            webView.addJavascriptInterface(new Object() {
                @android.webkit.JavascriptInterface
                public void printHTML(final String htmlContent, final String jobName) {
                    runOnUiThread(() -> startPrintJob(htmlContent, jobName, null));
                }

                @android.webkit.JavascriptInterface
                public void printHTML(final String htmlContent, final String jobName, final String paperSize) {
                    runOnUiThread(() -> startPrintJob(htmlContent, jobName, paperSize));
                }
            }, "AndroidPrinter");
        }

        handleIncomingIntent(getIntent(), false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent, true);
    }

    @Override
    public void onResume() {
        super.onResume();
        cleanupFinishedPrintWebView(false);
        BackgroundNotificationPlugin.applySavedBrandWindowColors(this);
    }

    @Override
    protected void onUserLeaveHint() {
        BackgroundNotificationPlugin.applyPendingLauncherAliasIfNeeded(getApplicationContext());
        super.onUserLeaveHint();
    }

    @Override
    public void onStop() {
        BackgroundNotificationPlugin.applyPendingLauncherAliasIfNeeded(getApplicationContext());
        if (isFinishing()) {
            CloudSyncForegroundService.handoffJsSyncToNative(getApplicationContext());
        }
        super.onStop();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        BackgroundNotificationPlugin.handleRuntimePermissionResult(requestCode, permissions, grantResults);
    }

    @Override
    public void onDestroy() {
        cleanupFinishedPrintWebView(true);
        CloudSyncForegroundService.handoffJsSyncToNative(getApplicationContext());
        shareExecutor.shutdownNow();
        super.onDestroy();
    }

    private void handleIncomingIntent(Intent intent, boolean isNewIntent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            handleShareIntent(intent);
            return;
        }
        handleShortcutIntent(intent, isNewIntent);
    }

    private void handleShortcutIntent(Intent intent, boolean isNewIntent) {
        Uri data = intent.getData();
        if (data == null) return;
        String shortcut = data.getQueryParameter("shortcut");
        if (shortcut == null || shortcut.trim().isEmpty()) return;

        final String safeShortcut = shortcut.replaceAll("[^a-zA-Z0-9_-]", "");
        if (safeShortcut.isEmpty()) return;

        String rawCode = data.getQueryParameter("code");
        final String safeCode = rawCode != null ? rawCode.trim() : "";

        try {
            JSONObject payload = new JSONObject();
            payload.put("action", safeShortcut);
            payload.put("code", safeCode);
            payload.put("ts", System.currentTimeMillis());

            // On cold launch (onCreate), WebView/React hasn't finished mounting listeners yet:
            // queue into SharedPreferences so App.tsx consumes it as soon as loading completes.
            if (!isNewIntent || !BackgroundNotificationPlugin.hasActiveBridge() || this.bridge == null || this.bridge.getWebView() == null) {
                SharedPreferences prefs = getSharedPreferences(PREFS_SHORTCUT_QUEUE, MODE_PRIVATE);
                prefs.edit().putString(KEY_PENDING_SHORTCUT, payload.toString()).apply();
                return;
            }

            // On warm onNewIntent: ACTION_VIEW is already delivered via Capacitor App's appUrlOpen listener,
            // so only dispatch custom JS event for non-ACTION_VIEW shortcut intents to avoid double firing.
            if (!Intent.ACTION_VIEW.equals(intent.getAction())) {
                WebView webView = this.bridge.getWebView();
                final String jsPayload = payload.toString();
                webView.post(() -> webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('android-shortcut-payload', { detail: " + jsPayload + " }));",
                    null
                ));
            }
        } catch (Exception ignored) {}
    }

    private void handleShareIntent(Intent intent) {
        final String action = intent.getAction();
        final String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
        final String sharedSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        final Uri singleStreamUri = Intent.ACTION_SEND.equals(action)
            ? getParcelableUri(intent, Intent.EXTRA_STREAM)
            : null;
        final ArrayList<Uri> multiStreamUris = Intent.ACTION_SEND_MULTIPLE.equals(action)
            ? getParcelableUriList(intent, Intent.EXTRA_STREAM)
            : null;

        shareExecutor.execute(() -> {
            try {
                JSONArray imagesArray = new JSONArray();
                if (singleStreamUri != null) {
                    String dataUrl = readAndCompressImageUri(singleStreamUri);
                    if (dataUrl != null) imagesArray.put(dataUrl);
                } else if (multiStreamUris != null) {
                    int limit = Math.min(4, multiStreamUris.size());
                    for (int i = 0; i < limit; i++) {
                        String dataUrl = readAndCompressImageUri(multiStreamUris.get(i));
                        if (dataUrl != null) imagesArray.put(dataUrl);
                    }
                }

                if ((sharedText == null || sharedText.trim().isEmpty()) && imagesArray.length() == 0) {
                    return;
                }

                JSONObject shareObj = new JSONObject();
                shareObj.put("text", sharedText != null ? sharedText.trim() : "");
                shareObj.put("subject", sharedSubject != null ? sharedSubject.trim() : "");
                shareObj.put("images", imagesArray);
                shareObj.put("ts", System.currentTimeMillis());

                SharedPreferences prefs = getSharedPreferences(PREFS_SHARE_QUEUE, MODE_PRIVATE);
                prefs.edit().putString(KEY_PENDING_SHARE, shareObj.toString()).apply();

                if (!isFinishing() && !isDestroyed() && BackgroundNotificationPlugin.hasActiveBridge()) {
                    JSObject jsObj = new JSObject();
                    jsObj.put("ts", System.currentTimeMillis());
                    runOnUiThread(() -> BackgroundNotificationPlugin.deliverShareTargetToBridge(jsObj));
                }
            } catch (Exception ignored) {}
        });
    }

    @SuppressWarnings("deprecation")
    private Uri getParcelableUri(Intent intent, String key) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(key, Uri.class);
        }
        return intent.getParcelableExtra(key);
    }

    @SuppressWarnings("deprecation")
    private ArrayList<Uri> getParcelableUriList(Intent intent, String key) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableArrayListExtra(key, Uri.class);
        }
        return intent.getParcelableArrayListExtra(key);
    }

    private String readAndCompressImageUri(Uri uri) {
        if (uri == null) return null;
        try {
            int width;
            int height;
            try (InputStream is1 = getContentResolver().openInputStream(uri)) {
                if (is1 == null) return null;
                BitmapFactory.Options boundsOpts = new BitmapFactory.Options();
                boundsOpts.inJustDecodeBounds = true;
                BitmapFactory.decodeStream(is1, null, boundsOpts);
                width = boundsOpts.outWidth;
                height = boundsOpts.outHeight;
            }
            if (width <= 0 || height <= 0) return null;

            int maxDim = 1280;
            int sampleSize = 1;
            while (width / sampleSize > maxDim || height / sampleSize > maxDim) {
                sampleSize *= 2;
            }

            int orientation = ExifInterface.ORIENTATION_NORMAL;
            try (InputStream exifStream = getContentResolver().openInputStream(uri)) {
                if (exifStream != null) {
                    ExifInterface exif = new ExifInterface(exifStream);
                    orientation = exif.getAttributeInt(
                        ExifInterface.TAG_ORIENTATION,
                        ExifInterface.ORIENTATION_NORMAL
                    );
                }
            } catch (Exception ignored) {}

            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = Math.max(1, sampleSize);

            try (InputStream is2 = getContentResolver().openInputStream(uri)) {
                if (is2 == null) return null;
                Bitmap bmp = BitmapFactory.decodeStream(is2, null, decodeOpts);
                if (bmp == null) return null;

                bmp = applyExifOrientation(bmp, orientation);

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 82, baos);
                bmp.recycle();
                String base64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                return "data:image/jpeg;base64," + base64;
            }
        } catch (Exception | OutOfMemoryError e) {
            return null;
        }
    }

    private Bitmap applyExifOrientation(Bitmap source, int orientation) {
        if (source == null || orientation == ExifInterface.ORIENTATION_NORMAL || orientation == ExifInterface.ORIENTATION_UNDEFINED) {
            return source;
        }
        Matrix matrix = new Matrix();
        switch (orientation) {
            case ExifInterface.ORIENTATION_ROTATE_90:
                matrix.postRotate(90f);
                break;
            case ExifInterface.ORIENTATION_ROTATE_180:
                matrix.postRotate(180f);
                break;
            case ExifInterface.ORIENTATION_ROTATE_270:
                matrix.postRotate(270f);
                break;
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL:
                matrix.preScale(-1f, 1f);
                break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL:
                matrix.preScale(1f, -1f);
                break;
            case ExifInterface.ORIENTATION_TRANSPOSE:
                matrix.postRotate(90f);
                matrix.preScale(-1f, 1f);
                break;
            case ExifInterface.ORIENTATION_TRANSVERSE:
                matrix.postRotate(270f);
                matrix.preScale(-1f, 1f);
                break;
            default:
                return source;
        }
        try {
            Bitmap rotated = Bitmap.createBitmap(source, 0, 0, source.getWidth(), source.getHeight(), matrix, true);
            if (rotated != source) {
                source.recycle();
            }
            return rotated;
        } catch (OutOfMemoryError ignored) {
            return source;
        }
    }

    private void cleanupFinishedPrintWebView(boolean force) {
        if (activePrintWebView == null) return;
        boolean shouldDestroy = force;
        if (!shouldDestroy && activePrintJob != null) {
            try {
                shouldDestroy = activePrintJob.isCompleted() || activePrintJob.isCancelled() || activePrintJob.isFailed();
            } catch (Exception ignored) {
                shouldDestroy = true;
            }
        }
        if (!shouldDestroy) return;
        try {
            activePrintWebView.stopLoading();
            activePrintWebView.loadUrl("about:blank");
            activePrintWebView.clearHistory();
            activePrintWebView.removeAllViews();
            activePrintWebView.destroy();
        } catch (Exception ignored) {}
        activePrintWebView = null;
        activePrintJob = null;
    }

    private void startPrintJob(String htmlContent, String jobName, String paperSize) {
        if (isFinishing() || isDestroyed()) return;
        PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        if (printManager == null) return;

        cleanupFinishedPrintWebView(true);

        final WebView printWebView = new WebView(this);
        activePrintWebView = printWebView;
        WebSettings settings = printWebView.getSettings();
        settings.setJavaScriptEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setDefaultTextEncodingName("UTF-8");
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);

        final PrintAttributes.Builder attrBuilder = new PrintAttributes.Builder();
        attrBuilder.setMinMargins(PrintAttributes.Margins.NO_MARGINS);
        if (paperSize != null) {
            String ps = paperSize.trim().toLowerCase(Locale.US);
            if ("a4".equals(ps)) {
                attrBuilder.setMediaSize(PrintAttributes.MediaSize.ISO_A4);
            } else if ("a5".equals(ps)) {
                attrBuilder.setMediaSize(PrintAttributes.MediaSize.ISO_A5);
            } else if ("80mm".equals(ps)) {
                // 80mm (~3150 mils) x long roll slice (~11000 mils)
                attrBuilder.setMediaSize(new PrintAttributes.MediaSize("ROLL_80MM", "80mm Thermal Roll", 3150, 11000));
            } else if ("58mm".equals(ps)) {
                attrBuilder.setMediaSize(new PrintAttributes.MediaSize("ROLL_58MM", "58mm Thermal Roll", 2283, 9500));
            } else if (ps.contains("x")) {
                try {
                    String[] parts = ps.split("x");
                    if (parts.length == 2) {
                        int wMils = Math.max(500, Math.round(Float.parseFloat(parts[0]) * 39.3701f));
                        int hMils = Math.max(500, Math.round(Float.parseFloat(parts[1]) * 39.3701f));
                        attrBuilder.setMediaSize(new PrintAttributes.MediaSize("LABEL_" + ps.toUpperCase(Locale.US), "Label " + ps, wMils, hMils));
                    }
                } catch (Exception ignored) {}
            }
        }

        final AtomicBoolean printTriggered = new AtomicBoolean(false);
        printWebView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (isFinishing() || isDestroyed() || !printTriggered.compareAndSet(false, true)) {
                    return;
                }
                String safeJob = (jobName != null && !jobName.trim().isEmpty()) ? jobName.trim() : "AndrewPrintJob";
                PrintDocumentAdapter printAdapter = printWebView.createPrintDocumentAdapter(safeJob);
                activePrintJob = printManager.print(safeJob, printAdapter, attrBuilder.build());
            }
        });

        // Load HTML with base URL and UTF-8 encoding to support Arabic characters
        printWebView.loadDataWithBaseURL("file:///android_asset/", htmlContent != null ? htmlContent : "", "text/html", "UTF-8", null);
    }
}

