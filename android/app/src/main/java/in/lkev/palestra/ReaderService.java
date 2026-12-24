package in.lkev.palestra;

import android.app.Service;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.ParcelFileDescriptor;
import android.os.Process;
import android.os.RemoteException;
import android.util.Log;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Reads the photos, one at a time, in a process that has nothing but what it is given: the photo, open files for the answers, and the
 * networks that come with the app.
 */
public final class ReaderService extends Service {
    static final int READ = 1, DONE = 2, FAILED = 3;
    private Messenger inbox;

    @Override public void onCreate() {
        HandlerThread thread = new HandlerThread("reader");
        thread.start();
        inbox = new Messenger(new Handler(thread.getLooper(), message -> { read(message); return true; }));
    }
    @Override public IBinder onBind(Intent intent) { return inbox.getBinder(); }
    /** Nobody waits any more, also for what is half done: its memory is needed elsewhere. */
    @Override public void onDestroy() { Process.killProcess(Process.myPid()); }

    private void read(Message message) {
        Bundle given = message.getData();
        Message answer = Message.obtain(null, FAILED, message.arg1, 0);
        try {
            byte[] photo;
            try (InputStream in = input(given, "photo")) { photo = Files.read(in); }
            byte[] words;
            try (InputStream in = input(given, "words")) { words = Files.read(in); }
            byte[][] found = Native.read(photo, asset("detector.onnx"), asset("body.onnx"), asset("hand.bin"), words);
            write(given, "text", found[0]);
            write(given, "sheet", found[1]);
            write(given, "strips", found[2]);
            answer.what = DONE;
        } catch (IOException | RuntimeException | OutOfMemoryError e) {
            Log.e("palestra", "reading", e);
        }
        try { message.replyTo.send(answer); } catch (RemoteException e) { Log.w("palestra", "nobody waits for the answer"); }
    }

    private byte[] asset(String name) throws IOException {
        try (InputStream in = getAssets().open("reader/" + name)) { return Files.read(in); }
    }
    @SuppressWarnings("deprecation") // the other way needs Android 13
    private static ParcelFileDescriptor file(Bundle given, String name) { return given.getParcelable(name); }
    private static InputStream input(Bundle given, String name) { return new ParcelFileDescriptor.AutoCloseInputStream(file(given, name)); }
    private static void write(Bundle given, String name, byte[] data) throws IOException {
        try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(file(given, name))) { if (data != null) out.write(data); }
    }
}
