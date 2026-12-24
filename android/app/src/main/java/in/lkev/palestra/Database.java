package in.lkev.palestra;

import android.content.Context;

import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;

/** The data. The page writes the questions (server/store.js); SQLite comes with the app, the same on every Android. */
final class Database {
    private static final int INTEGER = 1, REAL = 2, NOTHING = 5; // SQLITE_INTEGER...
    private static final String[] PARTS = {"", "-wal", "-shm"};

    private final Context context;
    private SQLiteConnection open;
    /** When something was last written, for the copies. */
    volatile long changed;
    private long total; // rows written since the data were opened

    Database(Context context) { this.context = context; }

    static File file(Context context) { return context.getDatabasePath("palestra.db"); }

    private static SQLiteConnection connect(File file) {
        File folder = file.getParentFile();
        if (folder != null) folder.mkdirs();
        return new BundledSQLiteDriver().open(file.getPath());
    }

    private SQLiteConnection connection() {
        if (open == null) {
            open = connect(file(context));
            total = 0;
        }
        return open;
    }

    /** {names, rows} of a question, {changes, id} of anything else. values: JSON; numbers are bound as SQLite reals, as node:sqlite does. */
    synchronized String query(String sql, String values) throws JSONException {
        SQLiteConnection db = connection();
        try (SQLiteStatement st = db.prepare(sql)) {
            JSONArray given = new JSONArray(values);
            for (int i = 0; i < given.length(); i++) {
                Object v = given.get(i);
                if (v == JSONObject.NULL) st.bindNull(i + 1);
                else if (v instanceof Number n) st.bindDouble(i + 1, n.doubleValue());
                else if (v instanceof String s) st.bindText(i + 1, s);
                else throw new JSONException("cannot bind " + v);
            }
            StringBuilder out = new StringBuilder();
            int columns = st.getColumnCount();
            if (columns == 0) {
                st.step();
                try (SQLiteStatement done = db.prepare("SELECT changes(), last_insert_rowid(), total_changes()")) {
                    done.step();
                    if (done.getLong(2) != total) changed = System.currentTimeMillis();
                    total = done.getLong(2);
                    return out.append("{\"changes\":").append(done.getLong(0)).append(",\"id\":").append(done.getLong(1)).append('}').toString();
                }
            }
            out.append("{\"names\":[");
            for (int c = 0; c < columns; c++) out.append(c == 0 ? "" : ",").append(JSONObject.quote(st.getColumnName(c)));
            out.append("],\"rows\":[");
            for (boolean first = true; st.step(); first = false) {
                out.append(first ? "[" : ",[");
                for (int c = 0; c < columns; c++) {
                    if (c > 0) out.append(',');
                    int type = st.getColumnType(c);
                    if (type == NOTHING) out.append("null");
                    else if (type == INTEGER) out.append(st.getLong(c));
                    else if (type == REAL) out.append(number(st.getDouble(c)));
                    else out.append(JSONObject.quote(st.getText(c)));
                }
                out.append(']');
            }
            return out.append("]}").toString();
        }
    }
    private static String number(double value) { return Double.isNaN(value) || Double.isInfinite(value) ? "null" : Double.toString(value); }

    /** A page that is gone can have left something half done. */
    synchronized void settle() {
        if (open != null && open.inTransaction()) run(open, "ROLLBACK");
    }

    private static void run(SQLiteConnection db, String sql) {
        try (SQLiteStatement st = db.prepare(sql)) { while (st.step()) { /* nothing to read */ } }
    }
    private static long ask(SQLiteConnection db, String sql) {
        try (SQLiteStatement st = db.prepare(sql)) { return st.step() ? st.getLong(0) : 0; }
    }

    /** Whether a workout is going on. */
    synchronized boolean training() {
        try { return ask(connection(), "SELECT count(*) FROM workouts WHERE finished_at IS NULL") > 0; } catch (RuntimeException e) { return false; }
    }

    /** {file, cut, strips, type} of a photo, or null. */
    synchronized String[] photo(long id) {
        try (SQLiteStatement st = connection().prepare("SELECT file, cut, strips, mime FROM photos WHERE id = ?")) {
            st.bindLong(1, id);
            if (!st.step()) return null;
            String[] out = new String[4];
            for (int c = 0; c < 4; c++) out[c] = st.isNull(c) ? null : st.getText(c);
            return out;
        }
    }

    /** A whole copy of the data as they are now, also while they are used. */
    static void copy(Context context, File to) throws IOException {
        File from = file(context), part = new File(to.getPath() + ".part");
        if (!from.exists()) throw new IOException("no data");
        File folder = to.getParentFile();
        if (folder != null) folder.mkdirs();
        part.delete();
        try (SQLiteConnection db = connect(from); SQLiteStatement st = db.prepare("VACUUM INTO ?")) {
            st.bindText(1, part.getPath());
            st.step();
        }
        if (!part.renameTo(to)) throw new IOException("copy not kept");
    }

    /** What is in a copy, once it is certain that it is whole and that this app can read it: {plans, workouts}. */
    static long[] check(Context context, File copy) throws IOException {
        long known;
        try (SQLiteConnection db = connect(file(context))) { known = ask(db, "PRAGMA user_version"); }
        try (SQLiteConnection db = connect(copy)) {
            try (SQLiteStatement st = db.prepare("PRAGMA quick_check(1)")) { if (!st.step() || !"ok".equals(st.getText(0))) throw new Files.Told("Copia danneggiata."); }
            long version = ask(db, "PRAGMA user_version");
            // Only tables: a copy never has anything that acts by itself.
            boolean ours = ask(db, "SELECT count(*) FROM sqlite_master WHERE name IN ('plans', 'plan_items', 'sets', 'photos')") == 4;
            if (version < 1 || !ours || ask(db, "SELECT count(*) FROM sqlite_master WHERE type IN ('trigger', 'view')") > 0) throw new Files.Told("Non è una copia di Palestra.");
            if (version > known) throw new Files.Told("Copia di una versione più recente. Aggiorna l’app e riprova.");
            return new long[]{ask(db, "SELECT count(*) FROM plans"), ask(db, "SELECT count(*) FROM workouts")};
        }
    }
    static long version(File file) {
        try (SQLiteConnection db = connect(file)) { return ask(db, "PRAGMA user_version"); }
    }

    /** Other data in the place of these: `from` is moved there. */
    synchronized void replace(File from) throws IOException {
        if (open != null) open.close();
        open = null;
        String to = file(context).getPath(), old = to + ".old";
        // With its journal, if something is still there.
        for (String part : PARTS) {
            new File(old + part).delete();
            if (new File(to + part).exists() && !new File(to + part).renameTo(new File(old + part))) throw new IOException("data not moved");
        }
        boolean done = from.renameTo(new File(to));
        for (String part : PARTS) {
            if (done) new File(old + part).delete();
            else new File(old + part).renameTo(new File(to + part));
        }
        if (!done) throw new IOException("copy not moved");
        changed = System.currentTimeMillis();
    }
}
