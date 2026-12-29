package app.atendimentoestetica;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * Abre o sistema em tela cheia, no Chrome do aparelho. As telas vêm sempre do servidor da clínica, então cada
 * atualização dele aparece aqui sem instalar nada.
 */
public class AbrirActivity extends LauncherActivity {
    static final String SEM_ATUALIZAR = "sem_atualizar";

    /**
     * Vai de outra tela do aplicativo para o sistema. Sem endereço no Intent, a LauncherActivity se fecha quando acha
     * que ainda há outra dela aberta; sem tarefa nova, ela se reabre e cai nesse mesmo caso.
     */
    static void abrir(Activity de, boolean semAtualizar) {
        de.startActivity(new Intent(de, AbrirActivity.class)
            .setData(Uri.parse(Endereco.ler(de)))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)
            .putExtra(SEM_ATUALIZAR, semAtualizar));
        de.finish();
    }

    private boolean pronto() {
        return Endereco.ler(this) != null && (getIntent().getBooleanExtra(SEM_ATUALIZAR, false) || !Atualizacao.temBaixada(this));
    }

    @Override
    protected boolean shouldLaunchImmediately() {
        return pronto();
    }

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        AtualizacaoJob.agendar(this);
        if (isFinishing() || pronto()) return;
        startActivity(new Intent(this, Endereco.ler(this) == null ? EnderecoActivity.class : AtualizarActivity.class));
        finish();
    }

    @Override
    protected Uri getLaunchingUrl() {
        String endereco = Endereco.ler(this);
        return endereco == null ? super.getLaunchingUrl() : Uri.parse(endereco + "/admin/agenda");
    }
}
