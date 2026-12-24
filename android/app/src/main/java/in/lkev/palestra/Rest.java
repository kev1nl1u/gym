package in.lkev.palestra;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;

/** The end of the rest, said by an alarm of the phone when the app is not in sight: with it in sight its own clock says it. */
public final class Rest extends BroadcastReceiver {
    private static final String CHANNEL = "recupero";
    private static final long LONGEST = 30 * 60_000, SHOWN = 10 * 60_000;
    private static final long[] VIBRATION = {0, 250, 120, 250, 120, 250};

    private static PendingIntent alarm(Context context, String text) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, Rest.class).putExtra("text", text), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void set(Context context, long ms, String text) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent alarm = alarm(context, text);
        alarms.cancel(alarm);
        if (ms < 0 || ms > LONGEST) return;
        long at = SystemClock.elapsedRealtime() + ms;
        // Without the permission, taken away in the settings of Android 12, it can be some minutes late.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm);
        else alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm);
    }

    static void clear(Context context) { context.getSystemService(NotificationManager.class).cancel(CHANNEL, 0); }

    /** "yes" or "no"; from Android 13 "ask" too, when the owner was never asked, and "again" after the first no. */
    static String allowed(MainActivity screen) {
        channel(screen);
        NotificationManager manager = screen.getSystemService(NotificationManager.class);
        boolean on = manager.areNotificationsEnabled() && manager.getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE;
        if (on) return "yes";
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || screen.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return "no";
        if (!asked(screen).getBoolean("asked", false)) return "ask";
        return screen.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) ? "again" : "no";
    }
    static SharedPreferences asked(Context context) { return context.getSharedPreferences("rest", Context.MODE_PRIVATE); }

    private static void channel(Context context) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Fine recupero", NotificationManager.IMPORTANCE_HIGH);
        channel.setVibrationPattern(VIBRATION);
        channel.enableVibration(true);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    @Override public void onReceive(Context context, Intent intent) {
        MainActivity screen = App.of(context).screen;
        if (screen != null && screen.inSight()) return;
        channel(context);
        PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        String text = intent.getStringExtra("text");
        context.getSystemService(NotificationManager.class).notify(CHANNEL, 0, new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.badge).setColor(context.getColor(R.color.act))
            .setContentTitle("Recupero finito").setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(open).setAutoCancel(true).setTimeoutAfter(SHOWN).build());
    }
}
