package app.atendimentoestetica;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Resposta do Android à instalação: quando ele quer a confirmação da pessoa, a tela aberta mostra o pedido. */
public class InstalacaoReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        int estado = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        AtualizarActivity.responder(estado, i.getParcelableExtra(Intent.EXTRA_INTENT));
    }
}
