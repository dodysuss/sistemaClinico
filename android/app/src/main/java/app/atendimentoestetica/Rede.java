package app.atendimentoestetica;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Leituras simples por HTTPS, com limite de tamanho. Nenhum dado da clínica nem do aparelho é enviado. */
final class Rede {
    private Rede() {}

    private static void ler(String url, OutputStream para, long limite) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        c.setRequestProperty("User-Agent", "app-android");
        try {
            if (c.getResponseCode() != 200) throw new IOException("resposta " + c.getResponseCode());
            try (InputStream de = c.getInputStream()) {
                byte[] b = new byte[16_384];
                long total = 0;
                for (int n; (n = de.read(b)) > 0; ) {
                    total += n;
                    if (total > limite) throw new IOException("grande demais");
                    para.write(b, 0, n);
                }
            }
        } finally {
            c.disconnect();
        }
    }

    static String texto(String url) throws IOException {
        ByteArrayOutputStream s = new ByteArrayOutputStream();
        ler(url, s, 1_000_000);
        return s.toString("UTF-8");
    }

    static void arquivo(String url, File destino) throws IOException {
        try (OutputStream s = new FileOutputStream(destino)) {
            ler(url, s, 60_000_000);
        }
    }
}
