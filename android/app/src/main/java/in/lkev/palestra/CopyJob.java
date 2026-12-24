package in.lkev.palestra;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** The copy in the folder of the owner, made when the app is out of sight: see Copies.soon(). */
public final class CopyJob extends JobService {
    @Override public boolean onStartJob(JobParameters job) {
        App app = App.of(this);
        app.work.execute(() -> {
            app.copies().copyToFolder();
            jobFinished(job, false);
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters job) { return true; } // cut short: once more
}
