/**
 * Translates common raw technical / English error messages (network, OAuth, Drive, WebBluetooth,
 * WebSerial, File/Crypto, Permissions) into clear, user-friendly Arabic error messages.
 */
export const formatArabicError = (
  err: unknown,
  fallback = "حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى."
): string => {
  if (!err) return fallback;

  const raw =
    typeof err === "string"
      ? err.trim()
      : err instanceof Error
      ? (err.message || "").trim()
      : typeof (err as any)?.message === "string"
      ? (err as any).message.trim()
      : typeof (err as any)?.error === "string"
      ? (err as any).error.trim()
      : String(err).trim();

  if (!raw || raw === "[object Object]" || raw === "undefined" || raw === "null") {
    return fallback;
  }

  const lower = raw.toLowerCase();

  // Already contains Arabic letters and does not wrap a raw JSON/Drive dump
  const hasArabic = /[\u0600-\u06FF]/.test(raw);
  const looksLikeWrappedJsonOrCode =
    raw.includes('{"error"') ||
    lower.includes("token expired") ||
    lower.includes("failed to fetch") ||
    lower.includes("no access token") ||
    lower.includes("gatt error") ||
    lower.includes("networkerror");

  if (hasArabic && !looksLikeWrappedJsonOrCode) {
    return raw;
  }

  // OAuth / Google Drive / Auth errors
  if (lower.includes("token expired") || lower.includes("invalid_grant") || lower.includes("401")) {
    return "انتهت صلاحية جلسة الاتصال بجوجل. يرجى إعادة ربط الحساب السحابي من الإعدادات.";
  }
  if (lower.includes("no access token")) {
    return "الحساب السحابي غير مرتبط حالياً. يرجى تسجيل الدخول بحساب جوجل أولاً.";
  }
  if (
    lower.includes("403") ||
    lower.includes("insufficientpermissions") ||
    lower.includes("accessnotconfigured")
  ) {
    return "صلاحيات Google Drive أو Gmail غير مكتملة. يرجى فصل الحساب وإعادة الربط والموافقة على كافة الأذونات.";
  }
  if (lower.includes("popup_closed") || lower.includes("popup closed") || lower.includes("access_denied")) {
    return "تم إغلاق نافذة تسجيل الدخول أو إلغاء منح الصلاحية.";
  }
  if (
    lower.includes("no auth code") ||
    lower.includes("failed to exchange code") ||
    lower.includes("redirect_uri_mismatch")
  ) {
    return "تعذر إتمام عملية التحقق مع خادم جوجل. يرجى التأكد من إعدادات الربط والمحاولة مرة أخرى.";
  }
  if (lower.includes("upload failed")) {
    return "تعذر رفع النسخة الاحتياطية إلى Google Drive. تأكد من اتصالك بالإنترنت ومساحة السحابة.";
  }
  if (lower.includes("download failed")) {
    return "تعذر تنزيل الملف من Google Drive. تأكد من الاتصال وحاول مجدداً.";
  }
  if (lower.includes("drive api") && lower.includes("error")) {
    return "تعذر التواصل مع خدمة Google Drive حالياً. يرجى المحاولة بعد قليل.";
  }
  if (lower.includes("server error")) {
    return "الخادم غير متاح مؤقتاً أو واجه خطأً داخلياً. يرجى المحاولة لاحقاً.";
  }

  // Network / Fetch errors
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network request failed") ||
    lower.includes("load failed") ||
    lower.includes("err_internet_disconnected") ||
    lower.includes("offline")
  ) {
    return "تعذر الاتصال بالشبكة. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.";
  }
  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "انتهت مهلة الاتصال قبل تلقي استجابة. يرجى المحاولة مرة أخرى.";
  }

  // Encryption / JSON / Import errors
  if (lower.includes("invalid encrypted format")) {
    return "تنسيق الملف المشفر غير صالح أو تالف.";
  }
  if (
    lower.includes("unexpected token") ||
    lower.includes("json") ||
    lower.includes("syntaxerror")
  ) {
    return "تعذر قراءة محتوى الملف لأنه غير صالح أو تالف.";
  }

  // Permissions / Hardware / Web APIs
  if (lower.includes("notallowederror") || lower.includes("permission denied")) {
    return "تم رفض الإذن المطلوب من النظام أو المتصفح. يرجى السماح بالصلاحية من الإعدادات.";
  }
  if (lower.includes("notfounderror")) {
    return "لم يتم العثور على الجهاز أو العنصر المطلوب.";
  }
  if (lower.includes("notreadableerror") || lower.includes("already in use")) {
    return "الجهاز أو المورد قيد الاستخدام من تطبيق آخر حالياً.";
  }
  if (lower.includes("ipc renderer unavailable")) {
    return "واجهة الاتصال بنظام الكمبيوتر غير متوفرة في بيئة التشغيل الحالية.";
  }
  if (lower.includes("cancelled") || lower.includes("canceled") || lower.includes("aborterror")) {
    return "تم إلغاء العملية.";
  }

  // Fallback for unrecognized English errors so users never see cryptic stack/English strings
  return fallback;
};
