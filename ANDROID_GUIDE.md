
# دليل تحويل تطبيق "أندرو" إلى تطبيق أندرويد (APK)

هذا الدليل يشرح كيفية تحويل الكود المصدري إلى تطبيق موبايل أندرويد، وكيفية تغيير الأيقونة وإدارة الصلاحيات الشاملة.

---

## 1. المتطلبات الأساسية (Prerequisites)

لإنشاء تطبيق أندرويد، يجب أن يكون لديك البرامج التالية مثبتة على جهازك:

1.  **Node.js**: (موجود لديك بالفعل).
2.  **Android Studio**: البرنامج الرسمي من جوجل لتطوير تطبيقات الأندرويد.
    *   قم بتحميله من: [developer.android.com/studio](https://developer.android.com/studio)
    *   أثناء التثبيت، تأكد من تثبيت **Android SDK** و **Android Virtual Device**.

---

## 2. تحضير الأيقونة وشاشة البداية (Icon & Splash)

لضمان ظهور شعار التطبيق كأيقونة، وعدم الخلط بينه وبين صورة شاشة البداية (Splash Screen)، **يجب عليك توفير ملفين منفصلين** في مجلد `assets`.

اتبع هذه الخطوات بدقة:

1.  أنشئ مجلداً باسم `assets` في المجلد الرئيسي للمشروع (بجانب `package.json`).
2.  **أيقونة التطبيق (App Icon):**
    *   جهز صورة الشعار **مربعة الشكل**.
    *   الأبعاد المفضلة: **1024x1024** بكسل.
    *   احفظها داخل مجلد `assets` باسم: `logo.png`.
    *   *ملاحظة: هذه الصورة ستكون الأيقونة التي تضغط عليها لفتح التطبيق.*

3.  **شاشة البداية (Splash Screen):**
    *   جهز صورة **مستطيلة (بشكل الهاتف)** تظهر عند فتح التطبيق.
    *   الأبعاد المفضلة: **1242x2208** بكسل (أو أي أبعاد طولية عالية الجودة).
    *   احفظها داخل مجلد `assets` باسم: `splash.png`.
    *   *ملاحظة: إذا لم تضع هذه الصورة، سيقوم النظام باستخدام `logo.png` وتمديدها، مما قد يفسد المظهر.*

4.  (اختياري) للوضع الداكن، يمكنك إضافة `splash-dark.png`.

**الخلاصة:** تأكد من وجود ملف `logo.png` (مربع) وملف `splash.png` (مستطيل) داخل مجلد `assets` قبل تنفيذ الأوامر التالية.

---

## 3. خطوات بناء التطبيق (Build Steps)

افتح "موجه الأوامر" (CMD) أو التيرمينال داخل مجلد المشروع، ونفذ الأوامر التالية بالترتيب:

### الخطوة 1: تثبيت المكتبات وتوليد الأيقونات
```bash
npm install
```
ثم لتوليد الأيقونات والصور بناءً على الملفات التي وضعتها في مجلد `assets`:
```bash
npm run resources
npm install -D @capacitor/assets
npx capacitor-assets generate
```
*هذا الأمر سيقوم بقراءة `logo.png` و `splash.png` وإنشاء جميع المقاسات اللازمة للأندرويد تلقائياً.*
npx cap add android
### الخطوة 2: بناء واجهة التطبيق
```bash
npm run build
```
*هذا الأمر يقوم بتحويل كود React إلى ملفات ويب جاهزة في مجلد `dist`.*

### الخطوة 3: إنشاء وتحديث مشروع الأندرويد
```bash
npx cap add android
npx cap sync
```
*الأمر الأول ينشئ المشروع (مرة واحدة)، والأمر الثاني ينسخ ملفات الويب والأيقونات الجديدة إلى داخل مجلد الأندرويد.*

---

## 4. إعداد الصلاحيات (Permissions) - خطوة هامة جداً

لكي تعمل جميع خصائص التطبيق (الكاميرا، الصوت، الطباعة، السحابة، الإشعارات)، يجب تعديل ملف الصلاحيات يدوياً.

1.  افتح المجلد التالي في متصفح الملفات:
    `android/app/src/main/AndroidManifest.xml`
2.  افتح الملف باستخدام أي محرر نصوص (Notepad أو VS Code).
3.  تأكد من أن الكود يحتوي على الصلاحيات التالية (قم بنسخها واستبدال المحتوى إذا لزم الأمر):

```xml
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.andrew.tailorapp">

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:supportsRtl="true"
        android:theme="@style/AppTheme"
        android:requestLegacyExternalStorage="true"
        android:usesCleartextTraffic="true">

        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            android:name=".MainActivity"
            android:label="@string/title_activity_main"
            android:theme="@style/AppTheme.NoActionBarLaunch"
            android:launchMode="singleTask"
            android:exported="true">

            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>

        </activity>

        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>

        <!-- Receivers for Scheduled local notifications when app is closed / background sleep -->
        <receiver android:name="com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher" />
        <receiver android:name="com.capacitorjs.plugins.localnotifications.NotificationDismissReceiver" />
        <receiver android:name="com.capacitorjs.plugins.localnotifications.LocalNotificationRestoreReceiver" 
            android:exported="true" 
            tools:replace="android:exported">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
                <action android:name="com.htc.intent.action.QUICKBOOT_POWERON"/>
            </intent-filter>
        </receiver>
    </application>

    <!-- Permissions -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.USB_PERMISSION" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    
    <!-- Camera for QR Scanning -->
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    
    <!-- Storage for Backup & Images -->
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />
    
    <!-- Bluetooth for Thermal Printers -->
    <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADVERTISE" />

    <!-- Location (Required for Bluetooth discovery) -->
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />

    <!-- Microphone -->
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />

    <!-- Exact Alarms & Boot Restore for Background Sleep/Closed Notifications (CRITICAL) -->
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

</manifest>
```

4.  احفظ الملف.

### تفاصيل صلاحيات العمل بالخلفية للطباعة والإشعارات (System & Printing Permissions)
لكي تمكن التطبيق من العمل بكامل كفاءته البرمجية على الهاتف، لا سيما ميزات الطباعة والتنبيهات:
1. **صلاحية العرض فوق التطبيقات (`SYSTEM_ALERT_WINDOW`):** تتيح للتطبيق إمكانية عرض التنبيهات المنبثقة وأخطاء خادم الطباعة وتدفق طباعة الإيصالات والباركود كإشعارات تفاعلية فوق أي تطبيق آخر دون الحاجة لفتح نافذة أندرو الرئيسية يدوياً.
2. **صلاحية كابلات USB المباشرة (`USB_PERMISSION`):** تمنح التطبيق صلاحية الكشف والاتصال التلقائي المباشر بالطابعات الحرارية السلكية الموصولة عبر كابل OTG/USB لتنفيذ مهام طباعة الباركود والإيصالات فوراً.
3. **صلاحية الخدمة في الخلفية (`FOREGROUND_SERVICE`):** تمنع نظام الأندرويد من قتل خدمة الطباعة ومزامنة النسخ الاحتياطي في الخلفية عند قفل الشاشة، مما يضمن تدفق الأوامر بسلاسة تامة.
4. **صلاحية منبهات الوقت الدقيق (`SCHEDULE_EXACT_ALARM` & `USE_EXACT_ALARM`):** تمكّن التطبيق من إحياء منبّه الهاتف في الجزء من الثانية الدقيق للموعد لتظهر تنبيهات الطلبات المستعجلة وجدول المأكولات والمواعيد دون أي تأخير من محرك حماية البطارية في الأندرويد.
5. **صلاحية استئناف التشغيل التلقائي (`RECEIVE_BOOT_COMPLETED`):** تسمح للتطبيق بإعادة جدولة كافة تنبيهاتك ومواعيدك المحفوظة محلياً تلقائياً بمجرد إعادة تشغيل الهاتف (Reboot) دون الحاجة لفتح التطبيق يدوياً.
6. **صلاحية تجاوز تحسين البطارية (`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`):** تمنح التطبيق إذناً لتجنب إيقافه أو تعليقه بواسطة نظام "Doze Mode" في الأندرويد.
7. **تلميح هام للهواتف الصينية (Xiaomi, Oppo, Huawei):** بعض الهواتف تمنع تشغيل التطبيقات تلقائياً في الخلفية افتراضياً لحفظ البطارية. لضمان عمل الإشعارات والطباعة 100%، توجّه إلى:
   - **إعدادات الهاتف (Settings)** -> **التطبيقات (Apps)** -> **إدارة التطبيقات (Manage Apps)** -> اختر تطبيق **"أندرو"** -> قم بتشغيل خيار **"التشغيل التلقائي" (Autostart)**.
   - ومن تبويب **موفّر البطارية (Battery Saver)** -> اختر **"بلا قيود" (No Restrictions)**.

### الخطوة 4: مزامنة التعديلات
```bash
npx cap sync
```

---

## 5. استخراج ملف APK النهائي

1.  افتح مشروع الأندرويد في Android Studio عن طريق الأمر:
    ```bash
    npx cap open android
    ```
2.  انتظر حتى ينتهي Android Studio من تحميل الملفات (Gradle Sync).
3.  من القائمة العلوية: **Build** -> **Build Bundle(s) / APK(s)** -> **Build APK(s)**.
4.  بعد الانتهاء، اضغط على **locate** في الرسالة التي تظهر للذهاب لملف `app-debug.apk`.

مبروك! تطبيقك الآن جاهز بأيقونة صحيحة وشاشة بداية منفصلة.

---

## 6. إعداد السحابة و Google Drive (حل مشكلة فشل الاتصال) 🔐

عند تحويل المشروع إلى تطبيق أندرويد وتثبيته على الهاتف، أو تشغيل برنامج الكمبيوتر، قد يفشل زر الربط السحابي (Google Drive) عند اختيار الحساب. يرجع هذا إلى **سياسة الحماية والأمان الصارمة من شركة جوجل**، حيث تمنع أي تطبيق موبايل أو ديسكتوب من الاتصال ببيانات المستخدم السحابية إلا إذا كان التطبيق مسجلاً وموثقاً بشهادة حماية خاصة بك (SHA-1 fingerprint) في منصة جوجل السحابية.

لقد قمنا بحل المشكلة البرمجية الأساسية في الكود بإضافة مُعرف العميل (`server_client_id`) في ملف الموارد المخصص بمشروع الأندرويد (`strings.xml`) والذي كان مفقوداً ويتسبب في فشل التعريف الفوري للبلجن على هواتف أندرويد.

لإتمام الربط وبدء تشغيل الخدمة السحابية على تطبيقك الخاص بنجاح، يجب عليك إعداد مشروعك الخاص على **Google Cloud** عبر الخطوات البسيطة التالية:

### الخطوة 1: استخراج بصمة الأمان للتطبيق الخاص بك (SHA-1 Fingerprint)

لقد قمنا بتثبيت وتوثيق بصمة الأمان (SHA-1 fingerprint) الرسمية والمسجلة لتطبيقك في إعدادات المنصة السحابية (Google Cloud Console):
*   **البصمة المسجلة حالياً وتعمل مع مشروعك السحابي:**
    ```text
    7B:38:2C:20:FE:02:C7:4F:BA:16:FC:6A:35:D5:24:10:8C:D8:F4:10
    ```

#### 🛡️ إجابة هامة: هل تتغير هذه البصمة في كل مرة أم تظل ثابتة؟
**البصمة تظل ثابتة في الحالات التالية وتتطلب وعياً عالي الأهمية منك كصاحب تطبيق متطور:**

1.  **في مرحلة التطوير (Debug Mode):**
    *   يقوم نظام الأندرويد بتوقيع التطبيق بمفتاح افتراضي يسمى `debug.keystore` يتم تخزينه تلقائياً في جهاز الكمبيوتر الخاص بك تحت المسار التالي:
        *   على ويندوز: `C:\Users\YOUR_USERNAME\.android\debug.keystore`
        *   على ماك/لينكس: `~/.android/debug.keystore`
    *   **طالما أنك تستخدم نفس جهاز الكمبيوتر لن تتغير البصمة أبداً.**
    *   *تنبيه:* إذا قمت بتغيير جهاز الكمبيوتر أو قمت بفرمتة النظام بالكامل، سيقوم الأندرويد ستوديو بإنشاء ملف مفتاح جديد كلياً وببصمة SHA-1 مختلفة، وبالتالي سيتوقف الربط السحابي حتى تقوم بنسخ البصمة الجديدة وتسجيلها في Google Cloud أو نسخ ملف الـ `debug.keystore` القديم لجهازك الجديد.

2.  **في مرحلة النشر والإنتاج (Release Mode - المتجر أو ملف APK رسمي للعملاء):**
    *   هنا **يجب** أن تقوم بإنشاء ملف مفتاح رسمي خاص بك يدوياً (ملف بامتداد `.jks` أو `.keystore`) عبر الأندرويد ستوديو، وهو ما يسمى بـ **صندوق المفاتيح للإنتاج (Production Keystore)**.
    *   هذا المفتاح عندما تقوم بإنشائه وتوقيع تطبيقك به، **يظل ثابتاً 100% مدى الحياة** ولا يتغير أبداً طالما أنك تحتفظ بنسخة من ملف المفتاح وكلمة المرور الخاصة به في مكان آمن (على حاسوبك أو غوغل درايف).
    *   أثناء الرفع لمتجر Google Play، تقوم جوجل بحماية وإدارة مفتاح الإنتاج هذا تحت اسم (Google Play App Signing)، وتظل البصمة ثابتة لجميع المستخدمين الذين يقومون بتحميل تطبيقك من المتجر.

---

### كيفية الحفاظ التام عليها أو استخراجها مجدداً عند التطوير:
1. افتح مشروع الأندرويد في **Android Studio**.

**🔥 الطريقة الأسهل والأكثر ضماناً لتجنب مشاكل الجافا (JAVA_HOME):**
1. داخل برنامج Android Studio، اضغط على زر **`Ctrl`** مرتين متتاليتين بسرعة (Double-tap Ctrl) لفتح نافذة البحث السريع "Run Anything".
2. في شريط البحث الذي يظهر، اكتب الأمر التالي واضغط Enter:
   `gradle signingReport`
3. في نافذة التشغيل بالأسفل، سيظهر لك نص به بصمات الأمان. ابحث عن السطر الذي يبدأ بـ **SHA1** (مثال: `SHA1: AA:BB:CC:DD...`). قم بنسخه وحفظه لاستخدامه في الخطوة التالية.

**(طرق بديلة في حال لم تعمل الطريقة السابقة):**
* **عبر القوائم الجانبية:** من القائمة اليمنى، اضغط على **Gradle** > اضغط على أيقونة الفيل (Execute Gradle Task) 🐘 بأعلى القائمة > اكتب `signingReport` واضغط Enter.
* **عبر الـ Terminal المدمج:** (قد يواجه مشاكل عدم تعريف الجافا `JAVA_HOME is not set`):
  - ويندوز: `.\gradlew signingReport`
  - ماك/لينكس: `./gradlew signingReport`

*(ملاحظة: يمكنك أيضاً الحصول عليه عند رفع التطبيق لمتجر Google Play من قسم "توقيع التطبيق بمستند الإدارة" App Signing).*

### الخطوة 2: تهيئة مشروع Google Cloud Console
1. توجه إلى موقع منصة جوجل السحابية: [console.cloud.google.com](https://console.cloud.google.com)
2. قم بإنشاء مشروع جديد باسم تطبيقك (أندرو مثلاً) أو اختر مشروعاً قائماً.
3. ابحث في شريط البحث العلوي عن **Google Drive API** واضغط على زر **Enable (تفعيل)** لتمكين الخدمة.
4. اذهب إلى **OAuth consent screen (شاشة موافقة OAuth)** من القائمة الجانبية:
   - اختر نوع المستخدم **External**.
   - املأ البيانات الأساسية (اسم التطبيق، ايميل الدعم).
   - في قسم **Scopes (النطاقات)** اضغط على إضافة نطاقات، وابحث عن نطاق الوصول المحدود التالي وقم بتفعيله:
     `.../auth/drive.file` (وهي صلاحية آمنة تتيح للتطبيق فقط تعديل وإنشاء ملفات أندرو للنسخ الاحتياطي الخاصة به ولا تملك وصولاً لبقية ملفات درايف الشخصية).
   - أضف بريدك الإلكتروني في قسم **Test users (مستخدمو الاختبار)** (ضروري جداً قبل نشر التطبيق رسمياً لتتمكن من تسجيل الدخول به).

### الخطوة 3: إنشاء مفاتيح الاتصال والتعريف (Credentials)
تجهيز المعرّفات المخصصة للأندرويد والويب:
1. اذهب لقسم **Credentials (المعلومات التعريفية)** من القائمة الجانبية.
2. اضغط على **Create Credentials** ثم اختر **OAuth client ID**.
3. **أولاً: إنشاء معرّف الأندرويد (Android Client):**
   - اختر Application type: **Android**.
   - كود الحزمة (Package name): املأه بـ `com.andrew.tailorapp` (مطابقاً تماماً لكود تطبيقك).
   - بصمة الشهادة الرقمية (SHA-1 fingerprint): قم بلصق البصمة التي قمت بنسخها من الخطوة رقم 1.
   - اضغط **Create**.
4. **ثانياً: إنشاء معرّف الويب/الكمبيوتر (Web Client) - وهو الأهم:**
   - اضغط **Create Credentials** مرة أخرى ثم **OAuth client ID**.
   - اختر Application type: **Web Application**.
   - في حقل **Authorized redirect URIs (روابط التوجيه المعتمدة)** قم بإضافة الروابط التالية:
     - `https://localhost` (وهي هامة جداً للتكامل التلقائي مع واجهة ويندوز وسينسخ الكود منها الرابط الراجع تلقائياً).
     - رابط الدومين الخاص بك أو في متصفح التطوير (مثل `http://localhost:3000/` أو رابط الاستضافة السحابية).
   - اضغط **Create**.
   - سيظهر لك مربع يحتوي على **Client ID (معرّف العميل)** و **Client Secret (سر العميل)**. قم بنسخهما وحفظهما.

### الخطوة 4: تشغيل الخدمة وتخصيصها في التطبيق
لديك طريقتان لتطبيق المفاتيح الجديدة وبدء المزامنة:

**الطريقة الأولى: من واجهة إعدادات التطبيق مباشرة (شاشتك التوضيحية):**
1. افتح تطبيق "أندرو" (الهاتف أو الكمبيوتر).
2. افتح قائمة **المزيد** -> **المزامنة السحابية** -> اضغط على خيار **ربط الحساب يدوياً**.
3. قم بلصق معرَّف الويب (`Client ID`) الجديد وسر العميل (`Client Secret`) في الخانات المخصصة ثم اضغط تحديث المفاتيح.
4. اضغط على زر **ربط الحساب** ومبروك! سيعمل الاتصال بكل سلاسة وأمان تام.

**الطريقة الثانية: كتابتهما كإعدادات افتراضية دائمة في الكود المصدري:**
1. افتح ملف كود الخدمات المخصصة: `/services/googleDriveService.ts`
2. في الأسطر الأولى من الملف، استبدل القيم التالية بمفاتيحك الجديدة:
   ```typescript
   let currentClientId = 'ضع_هنا_معرف_العميل_الخاص_بك_CLIENT_ID';
   let currentClientSecret = 'ضع_هنا_رمز_سر_العميل_CLIENT_SECRET';
   ```
3. افتح ملف إعدادات الكاباسيتور: `/capacitor.config.ts`
4. استبدل معرّف الخادم في قسم GoogleAuth بمفتاحك الجديد:
   ```typescript
   GoogleAuth: {
     scopes: ['profile', 'email', 'https://www.googleapis.com/auth/drive.file'],
     serverClientId: 'ضع_هنا_معرف_العميل_الخاص_بك_CLIENT_ID',
     forceCodeForRefreshToken: false,
   }
   ```
5. لتطبيق الإعداد على الأندرويد، نفذ الأمر التالي في التيرمينال:
   ```bash
   npx cap sync
   ```

سيعمل النظام بعد هذه التهيئة البسيطة على حفظ بياناتك محلياً ورفعها سحابياً وتأمين عملائك ليكون قابلاً للعمل على أي هاتف بضغطة زر واحدة!

