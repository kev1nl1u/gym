# Called by name: by the page, by the native library.
-keepclassmembers class in.lkev.palestra.Bridge { @android.webkit.JavascriptInterface <methods>; }
-keepclasseswithmembernames,includedescriptorclasses class * { native <methods>; }
-dontobfuscate
