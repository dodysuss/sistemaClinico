package app.atendimentoestetica;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import java.lang.ref.WeakReference;

/** Aparece ao abrir o aplicativo quando já existe uma versão nova baixada. */
public class AtualizarActivity extends Activity {
    private static WeakReference<AtualizarActivity> aberta = new WeakReference<>(null);
    private Button agora;
    private TextView erro;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        aberta = new WeakReference<>(this);
        setContentView(R.layout.atualizar);
        agora = findViewById(R.id.agora);
        erro = findViewById(R.id.erro);
        agora.setOnClickListener(v -> {
            agora.setEnabled(false);
            erro.setVisibility(View.GONE);
            new Thread(() -> {
                try {
                    Atualizacao.instalar(getApplicationContext());
                } catch (Exception e) {
                    runOnUiThread(this::falhou);
                }
            }).start();
        });
        // "Depois" abre o sistema agora; o convite volta na próxima abertura.
        findViewById(R.id.depois).setOnClickListener(v -> {
            startActivity(new Intent(this, AbrirActivity.class).putExtra(AbrirActivity.SEM_ATUALIZAR, true));
            finish();
        });
    }

    /** Vem do InstalacaoReceiver, sempre na tela principal. Sem esta tela aberta, não há o que mostrar. */
    static void responder(int estado, Intent pedido) {
        AtualizarActivity a = aberta.get();
        if (a == null || a.isDestroyed()) return;
        if (estado == PackageInstaller.STATUS_PENDING_USER_ACTION && pedido != null) {
            a.agora.setEnabled(true);
            a.startActivity(pedido);
        } else if (estado != PackageInstaller.STATUS_SUCCESS) a.falhou();
    }

    private void falhou() {
        if (isDestroyed()) return;
        agora.setEnabled(true);
        erro.setText(R.string.atualizar_falhou);
        erro.setVisibility(View.VISIBLE);
    }
}
