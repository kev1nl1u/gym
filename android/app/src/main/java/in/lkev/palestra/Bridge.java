package in.lkev.palestra;

import android.util.Base64;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.time.Instant;

/**
 * What the page can ask, as `android` (android/web/js/native.js). The answers are JSON, {error} when it went wrong; what takes time
 * ends with an event that has the name of the method. The page is the app's own: nobody else can call these.
 */
final class Bridge {
    /** Goes up when a method is added or changed: new pages say which one they need (LEVEL in native.js). */
    static final int LEVEL = 2;

    private final App app;
    private final MainActivity screen;

    Bridge(MainActivity screen) {
        this.screen = screen;
        app = App.of(screen);
    }

    private interface Task { String run() throws IOException, JSONException; }
    private static String answer(Task task) {
        try {
            String out = task.run();
            return out == null ? "{}" : out;
        } catch (IOException | JSONException | RuntimeException e) {
            App.log("page", e);
            return error(e.getMessage()).toString();
        }
    }
    static JSONObject error(String message) { return object("error", message == null ? "Errore imprevisto." : message); }
    /** name, value, name, value... */
    static JSONObject object(Object... parts) {
        try {
            JSONObject out = new JSONObject();
            for (int i = 0; i < parts.length; i += 2) out.put((String) parts[i], parts[i + 1] == null ? JSONObject.NULL : parts[i + 1]);
            return out;
        } catch (JSONException e) { throw new IllegalArgumentException(e); }
    }

    // --- Data and photos ---
    @JavascriptInterface public String query(String sql, String values) {
        try {
            return app.database().query(sql, values);
        } catch (JSONException | RuntimeException e) {
            return error(e.getMessage()).toString(); // the page tells what it was doing
        }
    }
    @JavascriptInterface public String photos() {
        String[] names = Files.photos(app).list((dir, name) -> !name.endsWith(".part"));
        return answer(() -> object("names", new JSONArray(names == null ? new String[0] : names)).toString());
    }
    @JavascriptInterface public String photo(String name) {
        return answer(() -> {
            File file = Files.in(Files.photos(app), name);
            byte[] head = new byte[12];
            try (FileInputStream in = new FileInputStream(file)) { if (in.read(head) < head.length) throw new IOException("too short"); }
            return object("head", Base64.encodeToString(head, Base64.NO_WRAP), "date", Instant.ofEpochMilli(file.lastModified()).toString()).toString();
        });
    }
    @JavascriptInterface public String savePhoto(String name, String data) {
        return answer(() -> { Files.write(Files.in(Files.photos(app), name), Base64.decode(data, Base64.DEFAULT)); return null; });
    }
    @JavascriptInterface public String removePhotos(String names) {
        return answer(() -> {
            JSONArray list = new JSONArray(names);
            for (int i = 0; i < list.length(); i++) Files.in(Files.photos(app), list.getString(i)).delete();
            return null;
        });
    }
    /** The names, under /lost/, of the photos that arrived when the page that wanted them was gone. */
    @JavascriptInterface public String lostPhotos() {
        String[] names = Camera.lost(app).list((dir, name) -> !name.endsWith(".part"));
        return answer(() -> object("names", new JSONArray(names == null ? new String[0] : names)).toString());
    }
    @JavascriptInterface public String dropPhoto(String name) { return answer(() -> { Files.in(Camera.lost(app), name).delete(); return null; }); }
    @JavascriptInterface public String read(int job, String photo, String sheet, String strips, String words) {
        return answer(() -> {
            File folder = Files.photos(app);
            app.reading().start(job, Files.in(folder, photo), Files.in(folder, sheet), Files.in(folder, strips), words);
            return null;
        });
    }
    @JavascriptInterface public void stopReading(int job) { app.reading().stop(job); }

    // --- The phone ---
    /** The end of a rest, in `ms` from now; before zero it is taken back. */
    @JavascriptInterface public String rest(double ms, String text) { return answer(() -> { Rest.set(app, (long) ms, text); return null; }); }
    @JavascriptInterface public void clearRest() { Rest.clear(app); }
    @JavascriptInterface public String notifications() { return Rest.allowed(screen); }
    @JavascriptInterface public void askNotifications() { screen.runOnUiThread(screen::askNotifications); }
    @JavascriptInterface public void awake(boolean on) { screen.runOnUiThread(() -> screen.stayAwake(on)); }

    // --- Versions ---
    @JavascriptInterface public String version() { return String.valueOf(app.pages().newest()); }
    @JavascriptInterface public void ready() { app.pages().ready(); }
    @JavascriptInterface public void broken(String why) { screen.takeBack(why); }
    @JavascriptInterface public void checkUpdates() { app.updates().check(true); }
    @JavascriptInterface public void getUpdate() { screen.runOnUiThread(screen::getUpdate); }

    // --- Copies ---
    @JavascriptInterface public boolean withoutPhotos() { return app.copies().withoutPhotos(); }
    @JavascriptInterface public void chooseFolder() { screen.runOnUiThread(screen::chooseFolder); }
    @JavascriptInterface public void forgetFolder() { app.copies().forgetFolder(); }
    @JavascriptInterface public void copyNow() { app.copies().soon(); }
    @JavascriptInterface public void setGoogle(boolean on) { app.copies().setGoogle(on); }
    @JavascriptInterface public void exportCopy() { screen.runOnUiThread(screen::exportCopy); }
    @JavascriptInterface public void chooseCopy() { screen.runOnUiThread(screen::chooseCopy); }
    @JavascriptInterface public void restore() { app.copies().restore(); }
    @JavascriptInterface public String status() { return status(app).toString(); }

    static JSONObject status(App app) {
        Copies copies = app.copies();
        return object("app", BuildConfig.VERSION_NAME + "." + app.pages().shown(), "update", app.updates().state(), "size", app.updates().size(),
            "folder", copies.folderName(), "copied", copies.copied(), "failed", copies.failed(), "google", copies.google());
    }
}
