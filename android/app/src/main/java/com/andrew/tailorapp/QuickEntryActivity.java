package com.andrew.tailorapp;

import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public class QuickEntryActivity extends AppCompatActivity {

    public static final String PREFS_QUICK_ENTRIES = "AndrewQuickEntries";
    public static final String KEY_PENDING_ENTRIES = "pending_entries";

    private static final String[] CATEGORY_IDS = {
        "materials", "rent", "electricity", "maintenance", "hospitality", "other"
    };
    private static final String[] CATEGORY_LABELS = {
        "خامات / أدوات", "إيجار", "كهرباء / مياه", "صيانة", "ضيافة", "نثريات أخرى"
    };

    private String currentMode = "expense";
    private TextView txtTitle;
    private TextView txtSubtitle;
    private Button btnSwitchMode;
    private EditText edtAmount;
    private EditText edtText;
    private Spinner spnCategory;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setContentView(R.layout.activity_quick_entry);

        View backdrop = findViewById(R.id.quick_entry_backdrop);
        if (backdrop != null) {
            final int basePadStart = backdrop.getPaddingStart();
            final int basePadTop = backdrop.getPaddingTop();
            final int basePadEnd = backdrop.getPaddingEnd();
            final int basePadBottom = backdrop.getPaddingBottom();
            ViewCompat.setOnApplyWindowInsetsListener(backdrop, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime()
                );
                v.setPaddingRelative(
                    basePadStart + insets.left,
                    basePadTop + insets.top,
                    basePadEnd + insets.right,
                    basePadBottom + insets.bottom
                );
                return windowInsets;
            });
            backdrop.setOnClickListener(v -> finish());
        }

        txtTitle = findViewById(R.id.txt_quick_title);
        txtSubtitle = findViewById(R.id.txt_quick_subtitle);
        btnSwitchMode = findViewById(R.id.btn_quick_switch_mode);
        edtAmount = findViewById(R.id.edt_quick_amount);
        edtText = findViewById(R.id.edt_quick_text);
        spnCategory = findViewById(R.id.spn_quick_category);
        Button btnCancel = findViewById(R.id.btn_quick_cancel);
        Button btnSave = findViewById(R.id.btn_quick_save);
        Button btnOpenApp = findViewById(R.id.btn_quick_open_app);

        ArrayAdapter<String> adapter = new ArrayAdapter<String>(
            this,
            android.R.layout.simple_spinner_item,
            CATEGORY_LABELS
        ) {
            @NonNull
            @Override
            public View getView(int position, @Nullable View convertView, @NonNull ViewGroup parent) {
                View v = super.getView(position, convertView, parent);
                if (v instanceof TextView) {
                    TextView tv = (TextView) v;
                    tv.setTextColor(Color.WHITE);
                    tv.setTextSize(14f);
                    tv.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
                }
                return v;
            }

            @Override
            public View getDropDownView(int position, @Nullable View convertView, @NonNull ViewGroup parent) {
                View v = super.getDropDownView(position, convertView, parent);
                v.setBackgroundColor(Color.parseColor("#1E293B"));
                if (v instanceof TextView) {
                    TextView tv = (TextView) v;
                    tv.setTextColor(Color.WHITE);
                    tv.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
                    tv.setPadding(28, 22, 28, 22);
                }
                return v;
            }
        };
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spnCategory.setAdapter(adapter);

        String requestedMode = resolveModeFromIntent(getIntent());
        applyMode(requestedMode);

        btnCancel.setOnClickListener(v -> finish());

        btnSwitchMode.setOnClickListener(v ->
            applyMode("expense".equals(currentMode) ? "note" : "expense")
        );

        btnSave.setOnClickListener(v -> saveAndClose());

        btnOpenApp.setOnClickListener(v -> {
            String shortcut = "expense".equals(currentMode) ? "quick_expense" : "quick_note";
            Intent mainIntent = new Intent(this, MainActivity.class);
            mainIntent.setAction(Intent.ACTION_VIEW);
            mainIntent.setData(Uri.parse("com.andrew.tailorapp://?shortcut=" + shortcut));
            mainIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(mainIntent);
            finish();
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyMode(resolveModeFromIntent(intent));
    }

    private String resolveModeFromIntent(Intent intent) {
        if (intent == null) return "expense";
        String extra = intent.getStringExtra("mode");
        if (!TextUtils.isEmpty(extra)) return extra;
        Uri data = intent.getData();
        if (data != null) {
            String queryMode = data.getQueryParameter("mode");
            if (!TextUtils.isEmpty(queryMode)) return queryMode;
        }
        return "expense";
    }

    private void applyMode(String mode) {
        currentMode = "note".equals(mode) ? "note" : "expense";
        if ("expense".equals(currentMode)) {
            txtTitle.setText("تسجيل مصروف سريع");
            txtSubtitle.setText("أضف المصروف فوراً في الخزينة دون فتح التطبيق بالكامل");
            btnSwitchMode.setText("ملاحظة");
            edtAmount.setVisibility(View.VISIBLE);
            spnCategory.setVisibility(View.VISIBLE);
            edtText.setHint("البيان (مثال: خيوط، أزرار، كهرباء...)");
            edtAmount.requestFocus();
        } else {
            txtTitle.setText("ملاحظة أو تذكير سريع");
            txtSubtitle.setText("احفظ ملاحظة فورية وستظهر مباشرة في قائمة الملاحظات");
            btnSwitchMode.setText("مصروف");
            edtAmount.setVisibility(View.GONE);
            spnCategory.setVisibility(View.GONE);
            edtText.setHint("اكتب الملاحظة أو تفاصيل التذكير هنا...");
            edtText.requestFocus();
        }
    }

    private String normalizeNumericInput(String raw) {
        if (raw == null) return "";
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if (ch >= '\u0660' && ch <= '\u0669') {
                sb.append((char) ('0' + (ch - '\u0660')));
            } else if (ch >= '\u06F0' && ch <= '\u06F9') {
                sb.append((char) ('0' + (ch - '\u06F0')));
            } else if (ch == '\u066B' || ch == ',') {
                sb.append('.');
            } else {
                sb.append(ch);
            }
        }
        return sb.toString().trim();
    }

    private void saveAndClose() {
        String text = edtText.getText() != null ? edtText.getText().toString().trim() : "";

        try {
            JSONObject entry = new JSONObject();
            String nowIso = getIsoNow();
            entry.put("id", "quick-" + System.currentTimeMillis());
            entry.put("createdAt", nowIso);

            if ("expense".equals(currentMode)) {
                String amtStr = edtAmount.getText() != null ? normalizeNumericInput(edtAmount.getText().toString()) : "";
                double amount = 0;
                try {
                    amount = Double.parseDouble(amtStr);
                } catch (Exception ignored) {}

                if (amount <= 0) {
                    Toast.makeText(this, "يرجى إدخال مبلغ صحيح", Toast.LENGTH_SHORT).show();
                    edtAmount.requestFocus();
                    return;
                }
                int catPos = spnCategory.getSelectedItemPosition();
                String catId = (catPos >= 0 && catPos < CATEGORY_IDS.length) ? CATEGORY_IDS[catPos] : "other";
                String catLabel = (catPos >= 0 && catPos < CATEGORY_LABELS.length) ? CATEGORY_LABELS[catPos] : "مصروف سريع";

                entry.put("kind", "expense");
                entry.put("amount", amount);
                entry.put("category", catId);
                entry.put("title", text.isEmpty() ? catLabel : text);
            } else {
                if (text.isEmpty()) {
                    Toast.makeText(this, "يرجى كتابة نص الملاحظة", Toast.LENGTH_SHORT).show();
                    edtText.requestFocus();
                    return;
                }
                entry.put("kind", "note");
                entry.put("title", "ملاحظة سريعة");
                entry.put("content", text);
            }

            SharedPreferences prefs = getSharedPreferences(PREFS_QUICK_ENTRIES, MODE_PRIVATE);
            String raw = prefs.getString(KEY_PENDING_ENTRIES, "[]");
            JSONArray list = new JSONArray(raw);
            list.put(entry);
            prefs.edit().putString(KEY_PENDING_ENTRIES, list.toString()).apply();

            if (BackgroundNotificationPlugin.hasActiveBridge()) {
                JSObject payload = new JSObject();
                payload.put("count", list.length());
                BackgroundNotificationPlugin.deliverQuickEntryQueued(payload);
            }

            Toast.makeText(
                this,
                "expense".equals(currentMode) ? "✓ تم تسجيل المصروف السريع بنجاح" : "✓ تم حفظ الملاحظة السريعة",
                Toast.LENGTH_SHORT
            ).show();
            finish();
        } catch (Exception e) {
            Toast.makeText(this, "تعذر الحفظ، حاول مرة أخرى", Toast.LENGTH_SHORT).show();
        }
    }

    private String getIsoNow() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }
}

