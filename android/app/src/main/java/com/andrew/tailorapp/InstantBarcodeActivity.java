package com.andrew.tailorapp;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.DecodeHintType;
import com.google.zxing.ResultPoint;
import com.journeyapps.barcodescanner.BarcodeCallback;
import com.journeyapps.barcodescanner.BarcodeResult;
import com.journeyapps.barcodescanner.DecoratedBarcodeView;
import com.journeyapps.barcodescanner.DefaultDecoderFactory;

import java.util.Arrays;
import java.util.Collection;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

public class InstantBarcodeActivity extends AppCompatActivity {

    private static final int REQ_CAMERA = 4101;
    private DecoratedBarcodeView barcodeView;
    private Button btnToggleTorch;
    private TextView txtStatus;
    private EditText edtManualCode;
    private boolean torchOn = false;
    private boolean handledScan = false;

    private final StringBuilder hardwareKeyBuffer = new StringBuilder();
    private long lastHardwareKeyTime = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setContentView(R.layout.activity_instant_barcode);

        barcodeView = findViewById(R.id.barcode_scanner_view);
        btnToggleTorch = findViewById(R.id.btn_toggle_torch);
        txtStatus = findViewById(R.id.txt_scanner_status);
        edtManualCode = findViewById(R.id.edt_manual_code);
        ImageButton btnClose = findViewById(R.id.btn_close_scanner);
        Button btnManualSearch = findViewById(R.id.btn_manual_search);
        View topBar = findViewById(R.id.scanner_top_bar);
        View bottomBar = findViewById(R.id.scanner_bottom_bar);

        applySystemBarInsets(topBar, bottomBar);

        boolean hasFlash = getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH);
        if (!hasFlash) {
            btnToggleTorch.setVisibility(View.GONE);
        }

        Collection<BarcodeFormat> formats = Arrays.asList(
            BarcodeFormat.QR_CODE,
            BarcodeFormat.CODE_128,
            BarcodeFormat.CODE_39,
            BarcodeFormat.CODE_93,
            BarcodeFormat.EAN_13,
            BarcodeFormat.EAN_8,
            BarcodeFormat.UPC_A,
            BarcodeFormat.UPC_E,
            BarcodeFormat.ITF,
            BarcodeFormat.CODABAR,
            BarcodeFormat.DATA_MATRIX,
            BarcodeFormat.PDF_417,
            BarcodeFormat.AZTEC
        );
        Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        barcodeView.getBarcodeView().setDecoderFactory(new DefaultDecoderFactory(formats, hints, null, 0));
        barcodeView.setStatusText("");
        barcodeView.setTorchListener(new DecoratedBarcodeView.TorchListener() {
            @Override
            public void onTorchOn() {
                torchOn = true;
                btnToggleTorch.setText("إطفاء الفلاش");
            }

            @Override
            public void onTorchOff() {
                torchOn = false;
                btnToggleTorch.setText("الفلاش");
            }
        });

        btnClose.setOnClickListener(v -> finish());

        btnToggleTorch.setOnClickListener(v -> {
            try {
                if (torchOn) {
                    barcodeView.setTorchOff();
                } else {
                    barcodeView.setTorchOn();
                }
            } catch (Exception ignored) {}
        });

        btnManualSearch.setOnClickListener(v -> submitManualCode());
        edtManualCode.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEARCH ||
                (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
                submitManualCode();
                return true;
            }
            return false;
        });

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startContinuousDecode();
        } else {
            txtStatus.setText("يرجى السماح بإذن الكاميرا لتشغيل الماسح الفوري");
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
        }
    }

    private void applySystemBarInsets(View topBar, View bottomBar) {
        if (topBar != null) {
            final int baseStart = topBar.getPaddingStart();
            final int baseTop = topBar.getPaddingTop();
            final int baseEnd = topBar.getPaddingEnd();
            final int baseBottom = topBar.getPaddingBottom();
            ViewCompat.setOnApplyWindowInsetsListener(topBar, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                v.setPaddingRelative(
                    baseStart + insets.left,
                    baseTop + insets.top,
                    baseEnd + insets.right,
                    baseBottom
                );
                return windowInsets;
            });
        }
        if (bottomBar != null) {
            final int baseStart = bottomBar.getPaddingStart();
            final int baseTop = bottomBar.getPaddingTop();
            final int baseEnd = bottomBar.getPaddingEnd();
            final int baseBottom = bottomBar.getPaddingBottom();
            ViewCompat.setOnApplyWindowInsetsListener(bottomBar, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime()
                );
                v.setPaddingRelative(
                    baseStart + insets.left,
                    baseTop,
                    baseEnd + insets.right,
                    baseBottom + insets.bottom
                );
                return windowInsets;
            });
        }
    }

    private void startContinuousDecode() {
        barcodeView.decodeSingle(new BarcodeCallback() {
            @Override
            public void barcodeResult(BarcodeResult result) {
                if (handledScan || result == null || TextUtils.isEmpty(result.getText())) {
                    return;
                }
                handledScan = true;
                barcodeView.getRootView().performHapticFeedback(HapticFeedbackConstants.CONFIRM);
                openAppWithScannedCode(result.getText().trim());
            }

            @Override
            public void possibleResultPoints(List<ResultPoint> resultPoints) {
                // No-op
            }
        });
    }

    private void submitManualCode() {
        String code = edtManualCode.getText() != null ? edtManualCode.getText().toString().trim() : "";
        if (code.isEmpty()) {
            Toast.makeText(this, "اكتب الباركود أو رقم الطلب أولاً", Toast.LENGTH_SHORT).show();
            return;
        }
        handledScan = true;
        openAppWithScannedCode(code);
    }

    private void openAppWithScannedCode(String code) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setAction(Intent.ACTION_VIEW);
        launchIntent.setData(Uri.parse("com.andrew.tailorapp://?shortcut=scan_lookup&code=" + Uri.encode(code)));
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(launchIntent);
        finish();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                txtStatus.setText("وجّه الكاميرا نحو باركود الطلب أو المنتج أو بطاقة العميل ليفتح مباشرة عليه");
                startContinuousDecode();
                barcodeView.resume();
            } else {
                txtStatus.setText("إذن الكاميرا مرفوض. يمكنك إدخال الرمز يدوياً بالأسفل.");
            }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!handledScan && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            barcodeView.resume();
        }
    }

    @Override
    protected void onPause() {
        if (torchOn) {
            try {
                barcodeView.setTorchOff();
            } catch (Exception ignored) {}
        }
        barcodeView.pause();
        super.onPause();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (!handledScan && event.getAction() == KeyEvent.ACTION_DOWN) {
            int keyCode = event.getKeyCode();
            if (keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                String scanned = hardwareKeyBuffer.toString().trim();
                hardwareKeyBuffer.setLength(0);
                if (scanned.length() >= 2) {
                    handledScan = true;
                    openAppWithScannedCode(scanned);
                    return true;
                }
            } else {
                int unicodeChar = event.getUnicodeChar();
                if (unicodeChar > 31 && unicodeChar < 127) {
                    long now = System.currentTimeMillis();
                    if (lastHardwareKeyTime > 0 && (now - lastHardwareKeyTime) > 120) {
                        hardwareKeyBuffer.setLength(0);
                    }
                    lastHardwareKeyTime = now;
                    hardwareKeyBuffer.append((char) unicodeChar);
                }
            }
        }
        return super.dispatchKeyEvent(event);
    }
}

