package app.atendimentoestetica;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import org.json.JSONObject;

/** Primeira abertura (ou "Trocar endereço"): pergunta onde está o sistema e confere antes de guardar. */
public class EnderecoActivity extends Activity {
    private EditText campo;
    private TextView erro;
    private Button entrar;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        setContentView(R.layout.endereco);
        campo = findViewById(R.id.endereco);
        erro = findViewById(R.id.erro);
        entrar = findViewById(R.id.entrar);
        String atual = Endereco.ler(this);
        if (estado == null && atual != null) campo.setText(atual.replace("https://", ""));
        entrar.setOnClickListener(v -> conferir());
        campo.setOnEditorActionListener((v, acao, tecla) -> {
            conferir();
            return true;
        });
    }

    private void conferir() {
        if (!entrar.isEnabled()) return;
        String endereco = Endereco.limpar(campo.getText().toString());
        if (endereco == null) {
            mostrar(R.string.endereco_invalido);
            return;
        }
        erro.setVisibility(View.GONE);
        entrar.setEnabled(false);
        entrar.setText(R.string.conferindo);
        new Thread(() -> {
            int falha = 0;
            try {
                String texto = Rede.texto(endereco + "/api/health");
                boolean sistema;
                try {
                    sistema = "pulso".equals(new JSONObject(texto).optString("service"));
                } catch (org.json.JSONException e) {
                    sistema = false;
                }
                if (!sistema) falha = R.string.endereco_sem_sistema;
            } catch (Exception e) {
                falha = R.string.endereco_sem_resposta;
            }
            int resultado = falha;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                if (resultado != 0) {
                    mostrar(resultado);
                    return;
                }
                Endereco.gravar(this, endereco);
                startActivity(new Intent(this, AbrirActivity.class));
                finish();
            });
        }).start();
    }

    private void mostrar(int texto) {
        erro.setText(texto);
        erro.setVisibility(View.VISIBLE);
        entrar.setEnabled(true);
        entrar.setText(R.string.entrar);
    }
}
