package in.lkev.palestra;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** The only screen: the pages of the app in a WebView, and the windows of Android they need. */
public final class MainActivity extends Activity {
    private static final int OLDEST_ENGINE = 108; // for what the pages use, see android/web/js/first.js
    private static final int PHOTOS = 1, FOLDER = 2, EXPORT = 3, COPY = 4, NOTIFICATIONS = 5;
    private static final long TRIAL = 30_000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private App app;
    private WebView page;
    private ValueCallback<Uri[]> wanted; // the photos the page waits for
    private Uri taken; // where the camera puts the next one
    private volatile boolean inSight;
    private boolean choosing; // one of the windows of Android that were opened from here is in front

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        app = App.of(this);
        try {
            if (engine() < OLDEST_ENGINE) { tooOld(); return; }
            page = new WebView(this);
        } catch (RuntimeException e) { // it is being updated, or it was turned off
            App.log("no WebView", e);
            tooOld();
            return;
        }
        app.screen = this;
        if (state != null && state.getString("taken") != null) taken = Uri.parse(state.getString("taken"));
        layOut(page);
        setUp(page);
        String url = state == null ? null : state.getString("url");
        page.loadUrl(url != null && url.startsWith(Pages.HOME + "#") ? url : Pages.HOME);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    }

    // --- The page ---
    @SuppressLint("SetJavaScriptEnabled")
    private void setUp(WebView page) {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        page.setBackgroundColor(getColor(R.color.background));
        page.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // the photos chosen by the owner
        settings.setGeolocationEnabled(false);
        settings.setSupportZoom(false);
        settings.setTextZoom(Math.min(130, settings.getTextZoom())); // bigger than this the tables do not fit
        page.addJavascriptInterface(new Bridge(this), "android");
        page.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame()) {
                    app.database().settle();
                    app.pages().begin();
                    main.post(MainActivity.this::watch);
                }
                return app.pages().answer(request);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (Pages.HOST.equals(request.getUrl().getHost())) return false;
                open(new Intent(Intent.ACTION_VIEW, request.getUrl()));
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                App.log("the page stopped" + (detail.didCrash() ? "" : ", out of memory"), null);
                recreate();
                return true;
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> answer, FileChooserParams asked) {
                give(List.of());
                wanted = answer;
                choosePhotos(asked);
                return true;
            }
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.e("palestra", m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
                return true;
            }
        });
    }

    /** New pages that do not say in time that they work are taken back. */
    private void watch() {
        main.removeCallbacksAndMessages(this);
        int version = app.pages().shown();
        if (app.pages().onTrial()) main.postAtTime(() -> { if (inSight && app.pages().shown() == version) takeBack("no sign of life"); }, this, SystemClock.uptimeMillis() + TRIAL);
    }
    /** Pages that are on trial and do not work: the ones before come back. The good ones stay, whatever happens. */
    void takeBack(String why) {
        main.post(() -> {
            if (page == null || !app.pages().onTrial()) return;
            App.log(why, null);
            app.pages().refuse(app.pages().shown());
            page.loadUrl(Pages.HOME);
        });
    }

    void tell(String event, String data) {
        main.post(() -> { if (page != null) page.evaluateJavascript("window.fromAndroid && fromAndroid(" + JSONObject.quote(event) + "," + data + ")", null); });
    }
    void reload() { main.post(() -> { if (page != null) page.loadUrl(Pages.HOME); }); }

    /** An open window of the page closes first; from the first screen the app is left, not closed. */
    private void back() {
        if (page == null) { finish(); return; }
        page.evaluateJavascript("window.goBack ? goBack() : false", done -> {
            if ("true".equals(done)) return;
            if (page.canGoBack()) page.goBack();
            else moveTaskToBack(true);
        });
    }
    /** Until Android 12; then it is asked in onCreate. */
    @SuppressLint("GestureBackNavigation") @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { back(); }

    // --- What Android draws ---
    /**
     * The window has the whole screen, as Android wants from version 15: the bars get the colours of what is beside them, and the keyboard
     * its room. Before version 11 Android does it by itself.
     */
    private void layOut(View page) {
        LinearLayout all = new LinearLayout(this);
        all.setOrientation(LinearLayout.VERTICAL);
        View top = new View(this), bottom = new View(this);
        top.setBackgroundColor(getColor(R.color.background));
        bottom.setBackgroundColor(getColor(R.color.tabs));
        all.addView(top, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0));
        all.addView(page, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        all.addView(bottom, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            all.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()), keyboard = insets.getInsets(WindowInsets.Type.ime());
                all.setPadding(bars.left, 0, bars.right, 0);
                height(top, bars.top);
                height(bottom, Math.max(bars.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(all);
    }
    private static void height(View view, int pixels) {
        if (view.getLayoutParams().height == pixels) return;
        view.getLayoutParams().height = pixels;
        view.requestLayout();
    }

    /** The version of Chromium in the WebView of this phone, whoever made it. */
    private int engine() {
        Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(WebSettings.getDefaultUserAgent(this));
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }
    private void tooOld() {
        int room = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout all = new LinearLayout(this);
        all.setOrientation(LinearLayout.VERTICAL);
        all.setGravity(Gravity.CENTER);
        all.setPadding(room, room, room, room);
        TextView text = new TextView(this);
        text.setText("Per usare Palestra aggiorna Android System WebView, poi riapri l’app.");
        text.setTextSize(18);
        text.setTextColor(Color.WHITE);
        text.setGravity(Gravity.CENTER);
        text.setPadding(0, 0, 0, room);
        Button update = new Button(this);
        update.setText("Aggiorna");
        PackageInfo current = WebView.getCurrentWebViewPackage();
        update.setOnClickListener(v -> open(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + (current == null ? "com.google.android.webview" : current.packageName)))));
        all.addView(text);
        all.addView(update, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        setContentView(all);
    }

    void stayAwake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    // --- Coming and going ---
    boolean inSight() { return inSight; }
    @Override protected void onStart() {
        super.onStart();
        inSight = true;
        if (page != null) app.updates().check(false);
    }
    @Override protected void onStop() {
        inSight = false;
        if (page != null && !choosing) app.copies().left();
        super.onStop();
    }
    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (page != null) state.putString("url", page.getUrl());
        if (taken != null) state.putString("taken", taken.toString());
    }
    @Override protected void onDestroy() {
        if (app.screen == this) app.screen = null;
        main.removeCallbacksAndMessages(null);
        if (page != null) {
            if (page.getParent() instanceof ViewGroup around) around.removeView(page);
            page.destroy();
        }
        page = null;
        super.onDestroy();
    }

    // --- The windows of Android ---
    private boolean open(Intent intent) {
        try { startActivity(intent); return true; } catch (ActivityNotFoundException | SecurityException e) { App.log("nothing opens it", e); return false; }
    }
    /** The new app, see Updates.java. */
    void getUpdate() {
        Uri address = app.updates().address();
        if (address != null) open(new Intent(Intent.ACTION_VIEW, address));
    }
    /** what: the method of Bridge.java that asked, to say how it ended. */
    private void ask(Intent intent, int code, String what) {
        try {
            startActivityForResult(intent, code);
            choosing = true;
        } catch (ActivityNotFoundException e) {
            App.log(what, e);
            tell(what, Bridge.error("Nessuna app per i file su questo telefono.").toString());
        }
    }
    void askNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATIONS);
        else tell("notifications", "{}");
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        // Without results the question was closed before an answer.
        if (results.length > 0) Rest.asked(this).edit().putBoolean("asked", true).apply();
        tell("notifications", "{}");
    }
    /** It opens on the documents: the first folder of the phone cannot be given to an app. */
    void chooseFolder() {
        ask(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents")), FOLDER, "chooseFolder");
    }
    void exportCopy() {
        ask(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/zip").putExtra(Intent.EXTRA_TITLE, "Palestra " + LocalDate.now() + ".zip"), EXPORT, "exportCopy");
    }
    void chooseCopy() {
        ask(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/zip", "application/x-zip-compressed", "application/octet-stream"}), COPY, "chooseCopy");
    }

    private void choosePhotos(WebChromeClient.FileChooserParams asked) {
        boolean many = asked.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        List<Intent> ways = new ArrayList<>();
        if (asked.isCaptureEnabled()) {
            taken = Camera.next(this);
            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, taken).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            camera.setClipData(ClipData.newRawUri("", taken));
            ways.add(camera);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Intent gallery = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            if (many) gallery.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, Math.min(30, MediaStore.getPickImagesMaxLimit()));
            ways.add(gallery);
        }
        if (!asked.isCaptureEnabled()) ways.add(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many));
        for (Intent way : ways) {
            try { startActivityForResult(way, PHOTOS); choosing = true; return; } catch (ActivityNotFoundException | SecurityException e) { App.log("photos", e); }
        }
        give(List.of());
    }
    /**
     * The page always gets an answer, or it never asks again. On a phone with little memory it can be gone, closed by Android to make room
     * for the camera: then the photos wait for the next one.
     */
    private void give(List<Uri> photos) {
        ValueCallback<Uri[]> to = wanted;
        wanted = null;
        if (to != null) to.onReceiveValue(photos.isEmpty() ? null : photos.toArray(new Uri[0]));
        else if (!photos.isEmpty()) app.work.execute(() -> {
            Camera.keep(app, photos);
            reload();
        });
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        choosing = false;
        boolean good = result == RESULT_OK;
        Uri uri = good && data != null ? data.getData() : null;
        switch (code) {
            case PHOTOS -> {
                List<Uri> photos = new ArrayList<>();
                ClipData many = good && data != null ? data.getClipData() : null;
                if (good && taken != null) photos.add(taken);
                else if (many != null) for (int i = 0; i < many.getItemCount(); i++) photos.add(many.getItemAt(i).getUri());
                else if (uri != null) photos.add(uri);
                taken = null;
                app.work.execute(() -> {
                    List<Uri> ready = photos.stream().map(p -> Camera.readable(this, p)).filter(Objects::nonNull).collect(Collectors.toList());
                    main.post(() -> give(ready));
                });
            }
            case FOLDER -> app.copies().setFolder(uri);
            case EXPORT -> app.copies().export(uri);
            case COPY -> app.copies().open(uri);
            default -> { }
        }
    }
}
