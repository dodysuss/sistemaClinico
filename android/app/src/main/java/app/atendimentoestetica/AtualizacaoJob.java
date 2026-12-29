package app.atendimentoestetica;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.Log;

/** Duas vezes por dia, com internet: procura versão nova do aplicativo e, quando o Android deixa, instala sozinho. */
public class AtualizacaoJob extends JobService {
    private static final int ID = 1;

    static void agendar(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (s.getPendingJob(ID) != null) return;
        s.schedule(new JobInfo.Builder(ID, new ComponentName(c, AtualizacaoJob.class))
            .setPeriodic(12 * 60 * 60 * 1000L)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true)
            .build());
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            try {
                if (Atualizacao.baixar(this) && Atualizacao.semPerguntar(this)) Atualizacao.instalar(this);
            } catch (Exception e) {
                Log.w("Atualizacao", "fica para a próxima vez", e);
            }
            jobFinished(p, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        return false;
    }
}
