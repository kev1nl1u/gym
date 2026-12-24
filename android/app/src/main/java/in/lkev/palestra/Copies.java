package in.lkev.palestra;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Copies of everything in one file, "Palestra 2026-12-23 18.05.zip": the data, the photos, and what they are. In a folder chosen by
 * the owner, by themselves when something has changed, or wherever they are exported. The one for Google is made by CloudCopy.
 */
final class Copies {
    private static final int LAST = 2, DAYS = 3; // kept in the folder: the last ones, and the last of each day
    private static final long MOST = 2L << 30, HALF_DAY = 12 * 3_600_000;
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH.mm");

    private final App app;
    private final SharedPreferences kept;

    Copies(App app) {
        this.app = app;
        kept = settings(app);
    }
    static SharedPreferences settings(Context context) { return context.getSharedPreferences("copies", Context.MODE_PRIVATE); }

    String folderName() { return kept.getString("name", null); }
    Long copied() { return kept.contains("copied") ? kept.getLong("copied", 0) : null; }
    String failed() { return kept.getString("failed", null); }
    boolean google() { return kept.getBoolean("google", false); }

    void setGoogle(boolean on) {
        kept.edit().putBoolean("google", on).apply();
        app.tellStatus();
    }

    // --- In a folder ---
    void setFolder(Uri tree) {
        if (tree == null) { app.tell("chooseFolder", "{}"); return; }
        try {
            app.getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) {
            App.log("folder", e);
            app.tell("chooseFolder", Bridge.error("Cartella non utilizzabile. Scegline un’altra.").toString());
            return;
        }
        String[] name = DocumentsContract.getTreeDocumentId(tree).split(":", 2);
        kept.edit().putString("folder", tree.toString()).putString("name", name.length > 1 && !name[1].isEmpty() ? name[1] : "Memoria del telefono").remove("copied").remove("failed").apply();
        app.tell("chooseFolder", "{}");
        app.tellStatus();
        if (Database.file(app).exists()) soon();
    }
    void forgetFolder() {
        String folder = kept.getString("folder", null);
        kept.edit().remove("folder").remove("name").remove("copied").remove("failed").apply();
        if (folder != null) try {
            app.getContentResolver().releasePersistableUriPermission(Uri.parse(folder), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) { App.log("folder already gone", e); }
        app.tellStatus();
    }

    /** The app is out of sight: what has changed since the last copy goes in a new one. Not after every set: at the end of the workout. */
    void left() {
        long last = kept.getLong("copied", 0);
        if (!kept.contains("folder") || app.database().changed <= last) return;
        if (System.currentTimeMillis() - last > HALF_DAY || !app.database().training()) soon();
    }
    /** As a job, that Android lets finish also when the app is left. */
    void soon() {
        app.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(1, new ComponentName(app, CopyJob.class)).setMinimumLatency(0).setOverrideDeadline(2_000).build());
    }

    void copyToFolder() {
        String folder = kept.getString("folder", null);
        if (folder == null) return;
        long from = System.currentTimeMillis();
        ContentResolver files = app.getContentResolver();
        Uri tree = Uri.parse(folder), copy = null;
        try {
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            copy = DocumentsContract.createDocument(files, parent, "application/zip", "Palestra " + LocalDateTime.now().format(TIME) + ".zip");
            if (copy == null) throw new IOException("no file");
            try (OutputStream out = files.openOutputStream(copy, "w")) { write(out); }
            kept.edit().putLong("copied", from).remove("failed").apply();
        } catch (IOException | RuntimeException e) {
            App.log("copy in the folder", e);
            if (copy != null) try { DocumentsContract.deleteDocument(files, copy); } catch (IOException | RuntimeException ignored) { App.log("half a copy is left", ignored); }
            kept.edit().putString("failed", "Copia non riuscita: cartella non disponibile o spazio esaurito.").apply();
            copy = null;
        }
        if (copy != null) try { clean(files, tree); } catch (IOException | RuntimeException e) { App.log("older copies are left", e); }
        app.tellStatus();
    }
    /** Nothing else in the folder is touched. */
    private static void clean(ContentResolver files, Uri tree) throws IOException {
        Map<String, String> own = new TreeMap<>(Comparator.reverseOrder()); // from the newest
        Uri inside = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor c = files.query(inside, new String[]{Document.COLUMN_DISPLAY_NAME, Document.COLUMN_DOCUMENT_ID}, null, null, null)) {
            while (c != null && c.moveToNext()) if (c.getString(0) != null && c.getString(0).matches("Palestra \\d{4}-\\d\\d-\\d\\d \\d\\d\\.\\d\\d( \\(\\d+\\))?\\.zip")) own.put(c.getString(0), c.getString(1));
        }
        Set<String> days = new HashSet<>();
        int n = 0;
        for (Map.Entry<String, String> copy : own.entrySet()) {
            boolean lastOfDay = days.add(copy.getKey().substring(0, "Palestra 2026-12-23".length())) && days.size() <= DAYS;
            if (n++ >= LAST && !lastOfDay) DocumentsContract.deleteDocument(files, DocumentsContract.buildDocumentUriUsingTree(tree, copy.getValue()));
        }
    }

    // --- One file with everything ---
    private void write(OutputStream to) throws IOException {
        File data = new File(app.getCacheDir(), "copy.db");
        Database.copy(app, data);
        try (ZipOutputStream zip = new ZipOutputStream(new BufferedOutputStream(to)); InputStream in = new FileInputStream(data)) {
            zip.putNextEntry(new ZipEntry("info.json"));
            zip.write(Bridge.object("app", "palestra", "at", System.currentTimeMillis(), "version", app.pages().shown()).toString().getBytes(StandardCharsets.UTF_8));
            zip.putNextEntry(new ZipEntry("palestra.db"));
            Files.pour(in, zip, MOST);
            // Photos do not get any smaller.
            zip.setLevel(Deflater.NO_COMPRESSION);
            File[] photos = Files.photos(app).listFiles((dir, name) -> !name.endsWith(".part"));
            if (photos != null) for (File photo : photos) {
                zip.putNextEntry(new ZipEntry("photos/" + photo.getName()));
                try (InputStream one = new FileInputStream(photo)) { Files.pour(one, zip, MOST); }
            }
        } finally { data.delete(); }
    }

    void export(Uri to) {
        if (to == null) { app.tell("exportCopy", "{}"); return; }
        app.work.execute(() -> {
            JSONObject end = new JSONObject();
            try (OutputStream out = app.getContentResolver().openOutputStream(to, "w")) {
                write(out);
            } catch (IOException | RuntimeException e) {
                App.log("export", e);
                end = Bridge.error("Esportazione non riuscita. Controlla lo spazio libero.");
            }
            app.tell("exportCopy", end.toString());
        });
    }

    private File opened() { return new File(app.getCacheDir(), "opened"); }

    /** Looks into a copy and says what is there: it takes the place of the data only after a yes. */
    void open(Uri from) {
        if (from == null) { app.tell("chooseCopy", "{}"); return; }
        app.work.execute(() -> {
            JSONObject end;
            try (InputStream in = app.getContentResolver().openInputStream(from)) {
                end = unpack(in);
            } catch (IOException | RuntimeException e) {
                App.log("copy", e);
                Files.delete(opened());
                end = Bridge.error(e instanceof Files.Told ? e.getMessage() : "Non è una copia di Palestra.");
            }
            app.tell("chooseCopy", end.toString());
        });
    }
    private JSONObject unpack(InputStream in) throws IOException {
        File to = opened(), photos = new File(to, "photos"), data = new File(to, "palestra.db");
        Files.delete(to);
        photos.mkdirs();
        long at = System.currentTimeMillis(), size = 0;
        int count = 0;
        try (ZipInputStream zip = new ZipInputStream(in)) {
            for (ZipEntry e; (e = zip.getNextEntry()) != null;) {
                String name = e.getName();
                if (name.equals("info.json")) at = new JSONObject(new String(Files.read(zip), StandardCharsets.UTF_8)).optLong("at", at);
                else if (name.equals("palestra.db") || name.startsWith("photos/") && !e.isDirectory()) {
                    File file = name.equals("palestra.db") ? data : Files.in(photos, name.substring(7));
                    try (FileOutputStream out = new FileOutputStream(file)) { size += Files.pour(zip, out, MOST - size); }
                    if (file != data && !name.startsWith("photos/foglio-") && !name.startsWith("photos/righe-")) count++;
                }
            }
        } catch (JSONException e) { throw new IOException(e); }
        if (!data.exists()) throw new IOException("no data in it");
        long[] inside = Database.check(app, data);
        return Bridge.object("at", at, "plans", inside[0], "workouts", inside[1], "photos", count);
    }

    /** The copy just opened becomes the data, and the page starts again. */
    void restore() {
        app.work.execute(() -> {
            File photos = Files.photos(app), old = new File(photos.getPath() + ".old"), from = opened();
            try {
                Files.delete(old);
                if (!photos.renameTo(old) || !new File(from, "photos").renameTo(photos)) throw new IOException("photos not moved");
                app.database().replace(new File(from, "palestra.db"));
                Files.delete(old);
                if (app.screen != null) app.screen.reload();
            } catch (IOException | RuntimeException e) {
                App.log("restore", e);
                // As it was before.
                if (old.exists()) {
                    Files.delete(photos);
                    old.renameTo(photos);
                }
                app.tell("restore", Bridge.error("Ripristino non riuscito. I dati sono quelli di prima.").toString());
            }
            Files.delete(from);
        });
    }

    /** Whether the data came back from Google, that does not have the photos; it is said once. */
    boolean withoutPhotos() {
        boolean bare = kept.getBoolean("bare", false);
        if (bare) kept.edit().remove("bare").commit();
        return bare;
    }
}
