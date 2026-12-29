package app.atendimentoestetica;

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
