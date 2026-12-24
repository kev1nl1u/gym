package in.lkev.palestra;

import android.app.Application;
import android.content.Context;
import android.util.Log;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** What lives as long as the app. Nothing is made before it is needed: this class also starts in the process that reads the photos. */
public final class App extends Application {
    private static final String TAG = "palestra";

    /** For what takes time, one thing after the other. */
    final ExecutorService work = Executors.newSingleThreadExecutor();
    private Database database;
    private Pages pages;
    private Copies copies;
    private Updates updates;
    private Reading reading;
    /** The screen, while there is one. */
    volatile MainActivity screen;

    static App of(Context context) { return (App) context.getApplicationContext(); }
    static void log(String what, Throwable error) { Log.e(TAG, what, error); }

    synchronized Database database() { return database == null ? database = new Database(this) : database; }
    synchronized Pages pages() { return pages == null ? pages = new Pages(this) : pages; }
    synchronized Copies copies() { return copies == null ? copies = new Copies(this) : copies; }
    synchronized Updates updates() { return updates == null ? updates = new Updates(this) : updates; }
    synchronized Reading reading() { return reading == null ? reading = new Reading(this) : reading; }

    /** Says something to the page: see on() in android/web/js/native.js. data: JSON. */
    void tell(String event, String data) {
        MainActivity now = screen;
        if (now != null) now.tell(event, data);
    }
    /** Something shown by the profile has changed. */
    void tellStatus() { tell("status", Bridge.status(this).toString()); }
}
