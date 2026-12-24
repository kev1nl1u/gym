package in.lkev.palestra;

import android.content.Context;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Small things about files. */
final class Files {
    private Files() {}

    /** Something wrong that the owner can understand, said as it is. */
    static final class Told extends IOException {
        Told(String message) { super(message); }
    }

    static File photos(Context context) {
        File folder = new File(context.getFilesDir(), "photos");
        folder.mkdirs();
        return folder;
    }

    /** A file of a folder, whose name has nothing but letters, digits, dots and dashes. */
    static File in(File folder, String name) throws IOException {
        if (!name.matches("[\\w-][\\w.-]{0,120}")) throw new IOException("not a name: " + name);
        return new File(folder, name);
    }

    static void delete(File file) {
        File[] inside = file.listFiles();
        if (inside != null) for (File f : inside) delete(f);
        file.delete();
    }

    /** Copies until the end, and says how much; more than `most` is an error. */
    static long pour(InputStream from, OutputStream to, long most) throws IOException {
        byte[] some = new byte[64 * 1024];
        long done = 0;
        for (int n; (n = from.read(some)) >= 0; done += n) {
            if (done + n > most) throw new IOException("too much data");
            to.write(some, 0, n);
        }
        return done;
    }

    static byte[] read(InputStream from) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        pour(from, out, 64L << 20);
        return out.toByteArray();
    }

    /** All or nothing: a file cut short never takes the place of a good one. */
    static void write(File file, byte[] data) throws IOException {
        File part = new File(file.getPath() + ".part");
        try (FileOutputStream out = new FileOutputStream(part)) {
            out.write(data);
            out.getFD().sync();
        }
        if (!part.renameTo(file)) throw new IOException("not written: " + file.getName());
    }
}
