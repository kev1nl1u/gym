package in.lkev.palestra;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;
import android.os.SystemClock;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Has a photo read by ReaderService. The page asks for one at a time (server/ocr.js); each ends with a "reading" event. */
final class Reading {
    // Half a minute on an old phone; an emulated one needs much more.
    private static final long LONGEST = BuildConfig.DEBUG ? 3_600_000 : 180_000, REST = 20_000;

    private record Job(int id, File photo, File sheet, File strips, File words, File text) {}

    private final App app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Messenger inbox = new Messenger(new Handler(Looper.getMainLooper(), answer -> { ended(answer.arg1, answer.what == ReaderService.DONE, "photo not read"); return true; }));
    private Job job; // all the rest happens on the main thread
    private boolean again; // it was already started over
    private Connection connection;

    /** The process that reads. A broken one is left for another. */
    private final class Connection implements ServiceConnection {
        Messenger service;
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            if (connection != this) return;
            service = new Messenger(binder);
            if (job != null) send();
        }
        @Override public void onServiceDisconnected(ComponentName name) { broken(); }
        @Override public void onBindingDied(ComponentName name) { broken(); }
        private void broken() {
            if (connection != this) return;
            leave();
            if (job == null) return;
            // It can be the end of the one before, that was told to stop: only the second time it is this photo.
            if (again) ended(job.id, false, "the reader stopped");
            else connect();
            again = true;
        }
    }

    Reading(App app) { this.app = app; }

    void start(int id, File photo, File sheet, File strips, String words) throws IOException {
        File given = new File(app.getCacheDir(), "words.txt"), text = new File(app.getCacheDir(), "found.json");
        Files.write(given, words.getBytes(StandardCharsets.UTF_8));
        main.post(() -> {
            job = new Job(id, photo, sheet, strips, given, text);
            again = false;
            main.removeCallbacksAndMessages(this);
            main.postAtTime(() -> { leave(); ended(id, false, "the reader takes too long"); }, this, SystemClock.uptimeMillis() + LONGEST);
            if (connection != null && connection.service != null) send();
            else if (connection == null) connect();
        });
    }

    /** The photo is not wanted any more: its reading gives way to the next one. */
    void stop(int id) {
        main.post(() -> {
            if (job == null || job.id != id) return;
            job = null;
            leave();
        });
    }

    private void connect() {
        connection = new Connection();
        if (app.bindService(new Intent(app, ReaderService.class), connection, Context.BIND_AUTO_CREATE)) return;
        leave();
        ended(job.id, false, "the reader did not start");
    }
    /** Its process ends with this: what it was doing stops, and its memory is free again. */
    private void leave() {
        if (connection == null) return;
        Connection old = connection;
        connection = null;
        try { app.unbindService(old); } catch (IllegalArgumentException e) { App.log("reader already gone", e); }
    }

    private void send() {
        Message message = Message.obtain(null, ReaderService.READ, job.id, 0);
        Bundle files = new Bundle();
        try {
            int write = ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE | ParcelFileDescriptor.MODE_WRITE_ONLY;
            files.putParcelable("photo", ParcelFileDescriptor.open(job.photo, ParcelFileDescriptor.MODE_READ_ONLY));
            files.putParcelable("words", ParcelFileDescriptor.open(job.words, ParcelFileDescriptor.MODE_READ_ONLY));
            files.putParcelable("text", ParcelFileDescriptor.open(job.text, write));
            files.putParcelable("sheet", ParcelFileDescriptor.open(job.sheet, write));
            files.putParcelable("strips", ParcelFileDescriptor.open(job.strips, write));
            message.setData(files);
            message.replyTo = inbox;
            connection.service.send(message);
        } catch (IOException | RemoteException e) {
            App.log("photo not sent", e);
            ended(job.id, false, "photo not sent");
        } finally {
            // The other process has its own.
            for (String name : files.keySet()) close(files, name);
        }
    }
    @SuppressWarnings("deprecation")
    private static void close(Bundle files, String name) {
        try { ((ParcelFileDescriptor) files.getParcelable(name)).close(); } catch (IOException e) { App.log(name, e); }
    }

    private void ended(int id, boolean good, String why) {
        if (job == null || job.id != id) return;
        Job done = job;
        job = null;
        main.removeCallbacksAndMessages(this);
        main.postAtTime(() -> { if (job == null) leave(); }, this, SystemClock.uptimeMillis() + REST);
        String text = null;
        if (good) try (FileInputStream in = new FileInputStream(done.text)) {
            text = new String(Files.read(in), StandardCharsets.UTF_8);
        } catch (IOException e) { App.log("answer not read", e); }
        // Made only when there was something to cut.
        if (done.sheet.length() == 0) done.sheet.delete();
        if (text == null) done.strips.delete();
        done.text.delete();
        app.tell("reading", (text == null ? Bridge.object("job", id, "error", why) : Bridge.object("job", id, "text", text)).toString());
    }
}
