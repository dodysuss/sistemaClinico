package app.atendimentoestetica;

import android.content.Context;
import android.content.SharedPreferences;
import java.net.URI;
import java.util.Locale;

/** O endereço do servidor da clínica: digitado no aparelho e guardado só nele. */
final class Endereco {
    private Endereco() {}

    /** "Minha.Clinica.com.br/admin" vira "https://minha.clinica.com.br"; o que não serve vira null. */
    static String limpar(String digitado) {
        String t = digitado == null ? "" : digitado.trim();
        if (t.isEmpty()) return null;
        if (!t.contains("://")) t = "https://" + t;
        try {
            URI u = new URI(t);
            String host = u.getHost();
            if (!"https".equalsIgnoreCase(u.getScheme()) || host == null || !host.contains(".") || u.getUserInfo() != null) return null;
            int porta = u.getPort();
            return "https://" + host.toLowerCase(Locale.ROOT) + (porta == -1 || porta == 443 ? "" : ":" + porta);
        } catch (Exception e) {
            return null;
        }
    }

    private static SharedPreferences guardado(Context c) {
        return c.getSharedPreferences("sistema", Context.MODE_PRIVATE);
    }

    static String ler(Context c) {
        return guardado(c).getString("endereco", null);
    }

    static void gravar(Context c, String endereco) {
        guardado(c).edit().putString("endereco", endereco).apply();
    }
}
