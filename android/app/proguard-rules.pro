# Capacitor Core & Custom Plugins
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}

# App Native Classes & JS Interfaces
-keep class com.andrew.tailorapp.** { *; }
-keepclassmembers class com.andrew.tailorapp.MainActivity$* {
    @android.webkit.JavascriptInterface <methods>;
}

# ZXing Barcode Scanner
-keep class com.google.zxing.** { *; }
-keep class com.journeyapps.barcodescanner.** { *; }

# Keep JSON & Serialization
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
