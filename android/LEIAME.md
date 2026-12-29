# Aplicativo Android

Abre o sistema do servidor da clínica em tela cheia, usando o Chrome do aparelho.

- **As telas** vêm sempre do servidor. Quando o servidor se atualiza pelo GitHub, o aplicativo já mostra a versão nova.
- **O aplicativo** é montado pelo GitHub (`.github/workflows/android.yml`) a cada mudança nesta pasta e publicado em *Releases*. O aparelho procura versão nova duas vezes por dia. Na primeira atualização o Android pede para confirmar; depois, no Android 12 ou mais novo, costuma ser sem perguntar.
- **O endereço do servidor** é digitado no aparelho e fica só nele. Para trocar, segure o ícone e toque em *Trocar endereço*.

## Preparar uma vez

1. No servidor, gere a chave que assina o aplicativo:

   ```bash
   openssl req -x509 -newkey rsa:3072 -nodes -days 14600 -subj "/CN=Atendimento" -keyout - -out - 2>/dev/null
   ```

2. Copie tudo o que apareceu, das linhas `BEGIN PRIVATE KEY` até `END CERTIFICATE`, e guarde em um lugar seguro, como um gerenciador de senhas. **Sem essa chave não dá para atualizar os aplicativos já instalados. Não mande para ninguém e não ponha no repositório.**
3. No GitHub: *Settings → Secrets and variables → Actions → New repository secret*. Nome: `ANDROID_CHAVE`. Valor: o que foi copiado.
4. Na aba *Actions*, ative os fluxos se o GitHub pedir, abra *Aplicativo Android* e toque em *Run workflow*.

O arquivo fica em *Releases*, e o botão para baixar aparece em *Meu perfil* quando o sistema é aberto em um Android.
