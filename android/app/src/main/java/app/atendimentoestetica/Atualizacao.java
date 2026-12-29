package app.atendimentoestetica;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import org.json.JSONObject;

/**
 * Atualiza o próprio aplicativo pela versão publicada no GitHub. Quem garante a origem é o Android: ele recusa
 * qualquer arquivo que não tenha a mesma assinatura do que já está instalado.
 */
final class Atualizacao {
    private Atualizacao() {}

    private static File arquivo(Context c) {
        return new File(c.getFilesDir(), "atualizacao.apk");
    }

    /** Há uma versão mais nova, inteira, esperando para instalar. */
    static boolean temBaixada(Context c) {
        File f = arquivo(c);
        if (!f.exists()) return false;
        PackageInfo p = c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
        if (p != null && c.getPackageName().equals(p.packageName) && codigo(p) > BuildConfig.VERSION_CODE) return true;
        f.delete();
        return false;
    }

    private static long codigo(PackageInfo p) {
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }

    /** Baixa a versão nova, se houver. Chamar fora da tela principal. */
    static boolean baixar(Context c) throws Exception {
        if (BuildConfig.REPOSITORIO.isEmpty()) return false;
        if (temBaixada(c)) return true;
        String base = "https://github.com/" + BuildConfig.REPOSITORIO + "/releases/latest/download/";
        if (new JSONObject(Rede.texto(base + "aplicativo.json")).getInt("versao") <= BuildConfig.VERSION_CODE) return false;
        File parte = new File(c.getFilesDir(), "atualizacao.parte");
        Rede.arquivo(base + "atendimento-estetica.apk", parte);
        if (!parte.renameTo(arquivo(c))) throw new IOException("não gravou");
        return temBaixada(c);
    }

    /** Depois da primeira atualização feita por aqui, o Android 12 ou mais novo aceita as próximas sem perguntar. */
    static boolean semPerguntar(Context c) {
        if (Build.VERSION.SDK_INT < 31) return false;
        try {
            return c.getPackageName().equals(c.getPackageManager().getInstallSourceInfo(c.getPackageName()).getInstallingPackageName());
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    static void instalar(Context c) throws IOException {
        PackageInstaller i = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = i.createSession(p);
        try (PackageInstaller.Session s = i.openSession(id)) {
            File f = arquivo(c);
            try (InputStream de = new FileInputStream(f); OutputStream para = s.openWrite("app", 0, f.length())) {
                byte[] b = new byte[65_536];
                for (int n; (n = de.read(b)) > 0; ) para.write(b, 0, n);
                s.fsync(para);
            }
            // O Android preenche a resposta neste Intent: por isso ele é mutável, e por isso só serve para o nosso receptor.
            int tipo = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(c, id, new Intent(c, InstalacaoReceiver.class), tipo).getIntentSender());
        }
    }
}
