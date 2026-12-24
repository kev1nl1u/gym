package in.lkev.palestra;

import android.app.backup.BackupAgent;
import android.app.backup.BackupDataInput;
import android.app.backup.BackupDataOutput;
import android.app.backup.FullBackupDataOutput;
import android.os.Build;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.IOException;

/**
 * The copy that Android makes with the ones of the other apps. To Google, only if the owner wants it and without the photos: there is
 * room for 25 MB. From one phone to another, always and with everything. App.java does not start here.
 */
public final class CloudCopy extends BackupAgent {
    private File copy() { return new File(getFilesDir(), "copy/palestra.db"); }
    /** Goes with the data when the owner wants the copy on Google: it stays so on the new phone. */
    private File wanted() { return new File(getFilesDir(), "copy/google"); }

    @Override public void onFullBackup(FullBackupDataOutput data) throws IOException {
        boolean toPhone = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && (data.getTransportFlags() & FLAG_DEVICE_TO_DEVICE_TRANSFER) != 0;
        boolean google = Copies.settings(this).getBoolean("google", false);
        if (!Database.file(this).exists() || !toPhone && !google) return;
        Database.copy(this, copy());
        fullBackupFile(copy(), data);
        if (google) {
            Files.write(wanted(), new byte[]{'1'});
            fullBackupFile(wanted(), data);
        }
        File[] photos = toPhone ? Files.photos(this).listFiles() : null;
        if (photos != null) for (File photo : photos) fullBackupFile(photo, data);
        Files.delete(copy().getParentFile());
    }

    /** On a new phone, before the app is opened for the first time. */
    @Override public void onRestoreFinished() {
        File data = Database.file(this), folder = data.getParentFile();
        if (!copy().exists() || data.exists() || folder == null) return;
        folder.mkdirs();
        if (!copy().renameTo(data)) return;
        String[] photos = Files.photos(this).list();
        Copies.settings(this).edit().putBoolean("bare", photos == null || photos.length == 0).putBoolean("google", wanted().exists()).commit();
        Files.delete(copy().getParentFile());
    }

    // The older way, by pieces: not used.
    @Override public void onBackup(ParcelFileDescriptor before, BackupDataOutput data, ParcelFileDescriptor after) { }
    @Override public void onRestore(BackupDataInput data, int version, ParcelFileDescriptor after) { }
}
