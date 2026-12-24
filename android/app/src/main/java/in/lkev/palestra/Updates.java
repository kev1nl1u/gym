package in.lkev.palestra;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * New versions, made by android/publish.mjs. Almost always only the pages change: a small file, in use from the next screen, without
 * questions. When the part in Java or the reader changes there is a new app: from here it is only announced, then the browser downloads it
 * and Android installs it over this one. An app from outside the Play Store that can install others looks like the ones that bring in
 * malware, and Play Protect blocks it as harmful. The list is signed: only what comes from who made this app is taken. Nothing is sent but
 * the request.
 */
final class Updates {
    private static final String KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE5aQZ483/gARXU9ty1tJbvQpMigxTJsZaGu+5Kc8d7cnq/VtbZdFRwXH/4GFdzdN0PzdH23UWcf/m7ayr9GiWRg==";
    private static final long EVERY = 4 * 3_600_000, MOST = 20L << 20; // bytes, for the pages

    private final App app;
    private final SharedPreferences kept;
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private volatile String state; // null, "checking", "latest", "loading", "page", "app" or "failed"
    private boolean busy;

    Updates(App app) {
        this.app = app;
        kept = app.getSharedPreferences("updates", Context.MODE_PRIVATE);
        // A download that was cut short, or a whole app: until version 2 it was installed from here.
        File[] old = folder().listFiles();
        if (old != null) for (File f : old) f.delete();
        if (next() != null) state = "app";
    }
    private File folder() {
        File folder = new File(app.getFilesDir(), "updates");
        folder.mkdirs();
        return folder;
    }
    /** The app of the list, {version, sdk, file, size...}, as long as it is newer than this one. */
    private JSONObject next() {
        try {
            JSONObject next = new JSONObject(kept.getString("next", "{}"));
            return next.optInt("version") > BuildConfig.VERSION_CODE ? next : null;
        } catch (JSONException e) { return null; }
    }
    /** How big it is, and where the browser finds it. */
    Long size() { JSONObject next = next(); return next == null ? null : next.optLong("size"); }
    Uri address() { JSONObject next = next(); return next == null ? null : Uri.parse(BuildConfig.UPDATES + next.optString("file")); }

    /** "page" only until the new pages are on the screen, or were taken back. */
    String state() { return "page".equals(state) && app.pages().newest() <= app.pages().shown() ? null : state; }
    private void say(String now) {
        state = now;
        app.tellStatus();
    }

    /** asked: by the owner, otherwise every few hours and without a word. */
    synchronized void check(boolean asked) {
        if (busy || !asked && System.currentTimeMillis() - kept.getLong("last", 0) < EVERY) return;
        busy = true;
        String before = state;
        network.execute(() -> {
            try {
                if (asked) say("checking");
                String now = look(asked);
                kept.edit().putLong("last", System.currentTimeMillis()).apply();
                say(now == null && asked ? "latest" : now);
            } catch (IOException | GeneralSecurityException | JSONException | RuntimeException e) {
                App.log("updates", e);
                say(asked ? "failed" : before);
            } finally {
                synchronized (this) { busy = false; }
            }
        });
    }

    private String look(boolean asked) throws IOException, GeneralSecurityException, JSONException {
        JSONObject list = signed(download("versions.json")), pages = list.getJSONObject("pages"), next = list.getJSONObject("app");
        int version = pages.getInt("version");
        if (version > app.pages().newest() && !app.pages().refused(version) && pages.getInt("bridge") <= Bridge.LEVEL) {
            if (asked) say("loading");
            File zip = new File(folder(), "pages.zip");
            download(pages, zip);
            unpack(zip, version);
        }
        kept.edit().putString("next", next.getInt("sdk") <= Build.VERSION.SDK_INT ? next.toString() : "{}").apply();
        return next() != null ? "app" : app.pages().newest() > app.pages().shown() ? "page" : null;
    }

    private static HttpURLConnection connect(String name) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(BuildConfig.UPDATES + name).openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", "Palestra");
        if (c.getResponseCode() == 200) return c;
        c.disconnect();
        throw new IOException(name + ": " + c.getResponseCode());
    }
    private static byte[] download(String name) throws IOException {
        HttpURLConnection c = connect(name);
        try (InputStream in = c.getInputStream()) { return Files.read(in); } finally { c.disconnect(); }
    }
    /** A file of the list, {file, size, sha256}: kept only if it is exactly that one. */
    private static void download(JSONObject what, File to) throws IOException, GeneralSecurityException, JSONException {
        File part = new File(to.getPath() + ".part");
        HttpURLConnection c = connect(what.getString("file"));
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        long size;
        try (InputStream in = new DigestInputStream(c.getInputStream(), digest); FileOutputStream out = new FileOutputStream(part)) {
            size = Files.pour(in, out, Math.min(MOST, what.getLong("size")));
            out.getFD().sync();
        } finally { c.disconnect(); }
        StringBuilder sum = new StringBuilder();
        for (byte b : digest.digest()) sum.append(String.format("%02x", b));
        if (size != what.getLong("size") || !sum.toString().equals(what.getString("sha256"))) {
            part.delete();
            throw new IOException("not the file of the list: " + what.getString("file"));
        }
        if (!part.renameTo(to)) throw new IOException("not kept: " + to.getName());
    }

    /** {data, sign}: the list, once it is certain who wrote it. */
    static JSONObject signed(byte[] answer) throws GeneralSecurityException, JSONException {
        JSONObject both = new JSONObject(new String(answer, StandardCharsets.UTF_8));
        byte[] data = both.getString("data").getBytes(StandardCharsets.UTF_8);
        Signature check = Signature.getInstance("SHA256withECDSA");
        check.initVerify(KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.decode(KEY, Base64.DEFAULT))));
        check.update(data);
        if (!check.verify(Base64.decode(both.getString("sign"), Base64.DEFAULT))) throw new GeneralSecurityException("signature");
        return new JSONObject(new String(data, StandardCharsets.UTF_8));
    }

    private void unpack(File zip, int version) throws IOException {
        File to = app.pages().folder(version), part = new File(to.getPath() + ".part");
        Files.delete(part);
        try (ZipInputStream in = new ZipInputStream(new BufferedInputStream(new FileInputStream(zip)))) {
            long size = 0;
            for (ZipEntry e; (e = in.getNextEntry()) != null;) {
                File file = new File(part, e.getName());
                if (!file.getCanonicalPath().startsWith(part.getCanonicalPath() + File.separator)) throw new IOException("out of place: " + e.getName());
                if (e.isDirectory()) continue;
                file.getParentFile().mkdirs();
                try (OutputStream out = new FileOutputStream(file)) { size += Files.pour(in, out, MOST - size); }
            }
        } finally { zip.delete(); }
        // From here on it is one of the pages there are.
        if (!part.renameTo(to)) throw new IOException("pages not kept");
    }
}
