package in.lkev.palestra;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * The pages of the app (android/pages.mjs): the ones it was installed with, or newer ones arrived since (Updates.java). New ones are
 * on trial until they say that they work: the ones that never do are left for the ones before.
 */
final class Pages {
    static final String HOST = "appassets.androidplatform.net"; // kept by Google for this use, it is not on the network
    static final String HOME = "https://" + HOST + "/";
    private static final int TRIES = 3;
    private static final String CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob:; connect-src 'self'; "
        + "frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    private static final Map<String, String> TYPES = Map.of("html", "text/html", "js", "text/javascript", "css", "text/css", "png", "image/png", "jpg", "image/jpeg", "webp", "image/webp",
        "svg", "image/svg+xml", "woff2", "font/woff2", "txt", "text/plain");

    private final App app;
    private final File folder;
    private final SharedPreferences kept;
    private volatile int shown = BuildConfig.VERSION_CODE;

    Pages(App app) {
        this.app = app;
        folder = new File(app.getFilesDir(), "pages");
        kept = app.getSharedPreferences("pages", Context.MODE_PRIVATE);
        // The app was updated: older pages are of no use any more.
        for (int v : arrived()) if (v <= BuildConfig.VERSION_CODE) Files.delete(folder(v));
    }

    File folder(int version) { return new File(folder, String.valueOf(version)); }

    private int[] arrived() {
        String[] names = folder.list((dir, name) -> name.matches("\\d{1,9}"));
        int[] out = new int[names == null ? 0 : names.length];
        for (int i = 0; i < out.length; i++) out[i] = Integer.parseInt(names[i]);
        return out;
    }
    boolean refused(int version) { return kept.getInt("refused", 0) == version; }

    /** The ones the page will have the next time it is loaded. */
    synchronized int newest() {
        int best = BuildConfig.VERSION_CODE;
        for (int v : arrived()) if (v > best && !refused(v)) best = v;
        return best;
    }
    int shown() { return shown; }

    /** The page is about to be loaded. */
    synchronized void begin() {
        int next = newest();
        if (next != BuildConfig.VERSION_CODE && next != kept.getInt("good", 0)) {
            int tries = kept.getInt("trying", 0) == next ? kept.getInt("tries", 0) + 1 : 1;
            if (tries > TRIES) {
                refuse(next);
                begin();
                return;
            }
            // New pages can change the data too: a copy, in case they have to be taken back.
            if (tries == 1) try { Database.copy(app, before()); } catch (IOException | RuntimeException e) { App.log("copy before new pages", e); }
            kept.edit().putInt("trying", next).putInt("tries", tries).commit();
        }
        shown = next;
    }
    private File before() { return new File(app.getFilesDir(), "before.db"); }

    /** The page on the screen works. */
    synchronized void ready() {
        if (kept.getInt("good", 0) != shown) {
            kept.edit().putInt("good", shown).remove("trying").remove("tries").commit();
            for (int v : arrived()) if (v < shown) Files.delete(folder(v));
        }
        before().delete();
    }
    synchronized boolean onTrial() { return shown != BuildConfig.VERSION_CODE && shown != kept.getInt("good", 0); }

    /** Pages that do not work: back to the ones before, with the data as they were if the new ones changed their form. */
    synchronized void refuse(int version) {
        App.log("pages " + version + " refused", null);
        kept.edit().putInt("refused", version).remove("trying").remove("tries").commit();
        Files.delete(folder(version));
        File before = before();
        try {
            if (before.exists() && Database.version(before) != Database.version(Database.file(app))) app.database().replace(before);
        } catch (IOException | RuntimeException e) { App.log("data not taken back", e); }
        before.delete();
    }

    private InputStream open(String name) throws IOException {
        int version = shown;
        return version == BuildConfig.VERSION_CODE ? app.getAssets().open("pages/" + name) : new FileInputStream(new File(folder(version), name));
    }

    /** Every request of the page ends here: nothing goes through the network. */
    WebResourceResponse answer(WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (!HOST.equals(url.getHost()) || path == null || path.contains("..") || !"GET".equals(request.getMethod())) return missing();
        try {
            if (path.startsWith("/api/photos/")) return photo(url);
            if (path.startsWith("/lost/")) return response(200, "OK", "image/jpeg", new FileInputStream(Files.in(Camera.lost(app), path.substring(6))), false);
            if (path.equals("/notices.txt")) return response(200, "OK", "text/plain", app.getAssets().open("reader/notices.txt"), false);
            // The same addresses as on the site: /v/<version>/, and the few that never change.
            String name = path.equals("/") ? "index.html" : path.replaceFirst("^/v/\\d+/", "").replaceFirst("^/(?=icons/|fonts/)", "public/").replaceFirst("^/", "");
            String type = TYPES.get(name.substring(name.lastIndexOf('.') + 1));
            return response(200, "OK", type == null ? "application/octet-stream" : type, open(name), name.equals("index.html"));
        } catch (IOException | RuntimeException e) {
            App.log(path, e);
            return missing();
        }
    }

    /** As picture() in server/app.js: the sheet alone, with ?intera the photo as it was, with ?righe its rows. */
    private WebResourceResponse photo(Uri url) throws IOException {
        String[] photo = app.database().photo(Long.parseLong(url.getLastPathSegment()));
        if (photo == null) return missing();
        String query = url.getQuery() == null ? "" : url.getQuery();
        String name = query.startsWith("righe") ? photo[2] : query.startsWith("intera") || photo[1] == null ? photo[0] : photo[1];
        if (name == null) return missing();
        return response(200, "OK", name.equals(photo[0]) ? photo[3] : "image/jpeg", new FileInputStream(new File(Files.photos(app), name)), false);
    }

    private static WebResourceResponse missing() { return response(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]), false); }
    private static WebResourceResponse response(int code, String reason, String type, InputStream body, boolean page) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        if (page) headers.put("Content-Security-Policy", CSP);
        return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, code, reason, headers, body);
    }
}
