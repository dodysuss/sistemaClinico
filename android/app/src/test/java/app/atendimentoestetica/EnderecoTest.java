package app.atendimentoestetica;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class EnderecoTest {
    @Test
    public void aceitaDoJeitoQueAPessoaCopia() {
        assertEquals("https://sistema.exemplo.com.br", Endereco.limpar(" Sistema.Exemplo.com.br "));
        assertEquals("https://sistema.exemplo.com.br", Endereco.limpar("https://sistema.exemplo.com.br/admin/agenda?x=1"));
        assertEquals("https://sistema.exemplo.com.br:8443", Endereco.limpar("sistema.exemplo.com.br:8443"));
    }

    @Test
    public void recusaOQueNaoEHttpsOuEsconderiaOutroSite() {
        for (String ruim : new String[] {null, "", "  ", "clinica", "http://sistema.exemplo.com.br", "https://banco.com@outro.com", "javascript:alert(1)", "a b.com"})
            assertNull(ruim, Endereco.limpar(ruim));
    }
}
