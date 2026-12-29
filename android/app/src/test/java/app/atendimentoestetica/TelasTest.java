package app.atendimentoestetica;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.app.Application;
import android.app.job.JobScheduler;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.View;
import android.widget.EditText;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = {28, 34}, qualifiers = "pt-rBR-w411dp-h823dp-port-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class TelasTest {
    private Application app;
    private final List<ActivityController<AbrirActivity>> abertas = new ArrayList<>();

    @Before
    public void preparar() {
        app = RuntimeEnvironment.getApplication();
    }

    /** Deixa uma atualização "baixada", com a versão pedida. */
    private File baixada(int versao) throws Exception {
        File f = new File(app.getFilesDir(), "atualizacao.apk");
        try (FileOutputStream s = new FileOutputStream(f)) {
            s.write(new byte[200_000]);
        }
        PackageInfo p = new PackageInfo();
        p.packageName = app.getPackageName();
        p.versionCode = versao;
        shadowOf(app.getPackageManager()).setPackageArchiveInfo(f.getPath(), p);
        return f;
    }

    /** Como o Android abre pelo ícone: em uma tarefa nova. */
    private ActivityController<AbrirActivity> peloIcone() {
        abertas.add(Robolectric.buildActivity(AbrirActivity.class, new Intent().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)).create());
        return abertas.get(abertas.size() - 1);
    }

    /** A biblioteca conta as janelas vivas entre um teste e outro. */
    @After
    public void fechar() {
        abertas.forEach(ActivityController::destroy);
    }

    private String aberta() {
        Intent i = shadowOf(app).getNextStartedActivity();
        return i == null || i.getComponent() == null ? (i == null ? "nada" : i.getDataString()) : i.getComponent().getShortClassName();
    }

    private static void foto(Activity a, String nome) throws Exception {
        View v = a.getWindow().getDecorView();
        Bitmap b = Bitmap.createBitmap(v.getWidth(), v.getHeight(), Bitmap.Config.ARGB_8888);
        v.draw(new Canvas(b));
        File pasta = new File("build/telas");
        pasta.mkdirs();
        try (FileOutputStream s = new FileOutputStream(new File(pasta, nome + ".png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, s);
        }
    }

    @Test
    public void primeiraAberturaPerguntaOEnderecoEAgendaAProcura() {
        Activity a = peloIcone().get();
        assertTrue(a.isFinishing());
        assertEquals(".EnderecoActivity", aberta());
        assertEquals(1, app.getSystemService(JobScheduler.class).getAllPendingJobs().size());
    }

    @Test
    public void enderecoErradoAvisaENaoGuarda() throws Exception {
        Activity a = Robolectric.buildActivity(EnderecoActivity.class).setup().get();
        foto(a, "endereco");
        ((EditText) a.findViewById(R.id.endereco)).setText("http://clinica");
        a.findViewById(R.id.entrar).performClick();
        TextView erro = a.findViewById(R.id.erro);
        assertEquals(View.VISIBLE, erro.getVisibility());
        assertEquals(a.getString(R.string.endereco_invalido), erro.getText().toString());
        assertNull(Endereco.ler(app));
    }

    @Test
    public void comEnderecoVaiDiretoParaOSistema() {
        Endereco.gravar(app, "https://sistema.exemplo.com.br");
        AbrirActivity a = peloIcone().get();
        assertEquals("https://sistema.exemplo.com.br/admin/agenda", a.getLaunchingUrl().toString());
        assertEquals("https://sistema.exemplo.com.br/admin/agenda", aberta());
    }

    @Test
    public void versaoNovaBaixadaConvidaEDepoisDeixaEntrar() throws Exception {
        Endereco.gravar(app, "https://sistema.exemplo.com.br");
        baixada(BuildConfig.VERSION_CODE + 1);
        peloIcone();
        assertEquals(".AtualizarActivity", aberta());

        Activity a = Robolectric.buildActivity(AtualizarActivity.class).setup().get();
        foto(a, "atualizar");
        a.findViewById(R.id.depois).performClick();
        Intent i = shadowOf(app).getNextStartedActivity();
        assertTrue(i.getBooleanExtra(AbrirActivity.SEM_ATUALIZAR, false));
        // De propósito com a primeira ainda viva: ela não pode se fechar sozinha.
        abertas.add(Robolectric.buildActivity(AbrirActivity.class, i).create());
        AbrirActivity outra = abertas.get(1).get();
        assertEquals("https://sistema.exemplo.com.br/admin/agenda", outra.getLaunchingUrl().toString());
        assertEquals("https://sistema.exemplo.com.br/admin/agenda", aberta());
    }

    @Test
    public void versaoIgualOuMaisVelhaEDescartada() throws Exception {
        File f = baixada(BuildConfig.VERSION_CODE);
        assertFalse(Atualizacao.temBaixada(app));
        assertFalse(f.exists());
    }

    @Test
    public void instalarEntregaOArquivoAoAndroidEMostraOPedido() throws Exception {
        baixada(BuildConfig.VERSION_CODE + 1);
        Atualizacao.instalar(app);
        PackageInstaller.SessionInfo s = app.getPackageManager().getPackageInstaller().getAllSessions().get(0);
        assertNotNull(s);
        assertEquals(app.getPackageName(), s.getAppPackageName());

        Activity a = Robolectric.buildActivity(AtualizarActivity.class).setup().get();
        Intent resposta = new Intent()
            .putExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_PENDING_USER_ACTION)
            .putExtra(Intent.EXTRA_INTENT, new Intent("confirmar"));
        new InstalacaoReceiver().onReceive(app, resposta);
        assertEquals("confirmar", shadowOf(a).getNextStartedActivity().getAction());
        new InstalacaoReceiver().onReceive(app, new Intent().putExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE));
        assertEquals(View.VISIBLE, a.findViewById(R.id.erro).getVisibility());
    }
}
