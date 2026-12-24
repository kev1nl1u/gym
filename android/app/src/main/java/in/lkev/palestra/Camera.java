package in.lkev.palestra;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;

/** The photos on their way to the page: where the camera of the phone puts them, and the ones to be made readable first. */
public final class Camera extends ContentProvider {
    private static final long DAY = 86_400_000;

    private static File folder(Context context) {
        File folder = new File(context.getCacheDir(), "camera");
        folder.mkdirs();
        return folder;
    }

    /** A place for a photo. The ones of the days before were already taken by the page. */
    static Uri next(Context context) {
        File[] old = folder(context).listFiles();
        if (old != null) for (File f : old) if (f.lastModified() < System.currentTimeMillis() - DAY) f.delete();
        return new Uri.Builder().scheme("content").authority(BuildConfig.APPLICATION_ID + ".camera").appendPath(System.currentTimeMillis() + ".jpg").build();
    }

    /** The same photo, or a JPEG made from it when the page cannot open it: some phones save HEIC. null when the camera left nothing. */
    static Uri readable(Context context, Uri photo) {
        if ((BuildConfig.APPLICATION_ID + ".camera").equals(photo.getAuthority())) {
            try { return file(context, photo).length() > 0 ? photo : null; } catch (FileNotFoundException e) { return null; }
        }
        String type = context.getContentResolver().getType(photo);
        if (type == null || type.matches("image/(jpe?g|png|webp)") || Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return photo;
        try {
            Uri copy = next(context);
            File file = file(context, copy);
            Bitmap bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.getContentResolver(), photo), (decoder, info, source) -> {
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                int side = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
                if (side > 4000) decoder.setTargetSampleSize((side + 3999) / 4000);
            });
            try (FileOutputStream out = new FileOutputStream(file)) { bitmap.compress(Bitmap.CompressFormat.JPEG, 95, out); }
            bitmap.recycle();
            keepDate(context, photo, file);
            return copy;
        } catch (IOException | RuntimeException e) {
            App.log("photo not made readable", e);
            return photo;
        }
    }
    /** The day of the photo is the day of the sheet, when the sheet has none. */
    private static void keepDate(Context context, Uri photo, File copy) {
        try (InputStream in = context.getContentResolver().openInputStream(photo)) {
            if (in == null) return;
            String date = new ExifInterface(in).getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL);
            if (date == null) return;
            ExifInterface own = new ExifInterface(copy.getPath());
            own.setAttribute(ExifInterface.TAG_DATETIME_ORIGINAL, date);
            own.saveAttributes();
        } catch (IOException | RuntimeException e) { App.log("no date", e); } // the photo is good all the same
    }

    /** Where the photos wait that no page was there to take: see takeLost() in android/web/js/api.js. */
    static File lost(Context context) {
        File folder = new File(context.getFilesDir(), "lost");
        folder.mkdirs();
        return folder;
    }
    static void keep(Context context, List<Uri> photos) {
        for (int i = 0; i < photos.size(); i++) {
            try (InputStream in = context.getContentResolver().openInputStream(photos.get(i))) {
                if (in != null) Files.write(new File(lost(context), System.currentTimeMillis() + "-" + i + ".jpg"), Files.read(in));
            } catch (IOException | RuntimeException e) { App.log("photo lost", e); }
        }
    }

    private static File file(Context context, Uri uri) throws FileNotFoundException {
        try { return Files.in(folder(context), String.valueOf(uri.getLastPathSegment())); } catch (IOException e) { throw new FileNotFoundException(e.getMessage()); }
    }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(getContext(), uri), ParcelFileDescriptor.parseMode(mode));
    }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public Cursor query(Uri uri, String[] columns, String where, String[] values, String order) {
        MatrixCursor out = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        try { out.addRow(new Object[]{uri.getLastPathSegment(), file(getContext(), uri).length()}); } catch (FileNotFoundException e) { App.log("photo", e); }
        return out;
    }
    @Override public boolean onCreate() { return true; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String where, String[] values) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String where, String[] args) { return 0; }
}
