import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FormField } from '@/components/form-field';
import { PrimaryButton } from '@/components/primary-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, type ThemeColor } from '@/constants/theme';
import { useConta } from '@/context/conta-context';
import { useFeedback } from '@/context/feedback-context';
import { useTheme } from '@/hooks/use-theme';
import { URL_API } from '@/services/api';
import { confirmar } from '@/utils/confirmar';

const STATUS: Record<string, { texto: string; icone: 'cloud-done' | 'cloud-sync' | 'cloud-off'; cor: ThemeColor }> = {
  sincronizado: { texto: 'Backup em dia', icone: 'cloud-done', cor: 'success' },
  sincronizando: { texto: 'Sincronizando…', icone: 'cloud-sync', cor: 'textSecondary' },
  erro: { texto: 'Servidor indisponível', icone: 'cloud-off', cor: 'danger' },
  'sem-credencial': { texto: 'Conta sem acesso', icone: 'cloud-off', cor: 'danger' },
  desconectado: { texto: 'Sem conta', icone: 'cloud-off', cor: 'textSecondary' },
};

function formatarHorario(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/**
 * Conta no back-end próprio do ValidaJá: criação (só um apelido), estado da
 * sincronização, envio manual, restauração do backup e desconexão.
 */
export function ContaCard() {
  const theme = useTheme();
  const { mostrarFeedback } = useFeedback();
  const { conta, status, ultimaSincronizacao, posicao, mensagemErro, criarConta, sincronizar, restaurarBackup, desconectar } =
    useConta();
  const [apelido, setApelido] = useState('');
  const [erroApelido, setErroApelido] = useState<string>();
  const [enviando, setEnviando] = useState(false);

  async function handleCriar() {
    const tamanho = apelido.trim().length;
    if (tamanho < 2 || tamanho > 30) {
      setErroApelido('Use de 2 a 30 caracteres.');
      return;
    }
    setEnviando(true);
    try {
      await criarConta(apelido);
      setApelido('');
      mostrarFeedback('Conta criada. Seus itens serão salvos no servidor.');
    } catch (erro) {
      mostrarFeedback(erro instanceof Error ? erro.message : 'Não foi possível criar a conta.', { tipo: 'erro' });
    } finally {
      setEnviando(false);
    }
  }

  async function handleSincronizar() {
    try {
      await sincronizar();
      mostrarFeedback('Backup enviado ao servidor');
    } catch {
      mostrarFeedback('Não foi possível falar com o servidor.', { tipo: 'erro' });
    }
  }

  async function handleRestaurar() {
    const confirmado = await confirmar({
      titulo: 'Restaurar backup do servidor?',
      mensagem: 'Os itens deste aparelho serão substituídos pelos itens salvos no servidor.',
      rotuloConfirmar: 'Restaurar',
      destrutivo: true,
    });
    if (!confirmado) return;
    try {
      const total = await restaurarBackup();
      mostrarFeedback(`${total} ${total === 1 ? 'item restaurado' : 'itens restaurados'} do servidor`);
    } catch {
      mostrarFeedback('Não foi possível baixar o backup.', { tipo: 'erro' });
    }
  }

  async function handleDesconectar() {
    const confirmado = await confirmar({
      titulo: 'Desconectar a conta?',
      mensagem:
        'Os itens continuam no aparelho, mas deixam de ser enviados ao servidor. A chave de acesso da conta é apagada deste aparelho, então não será possível reconectar a ela; depois você pode criar outra conta.',
      rotuloConfirmar: 'Desconectar',
      destrutivo: true,
    });
    if (!confirmado) return;
    await desconectar();
    mostrarFeedback('Conta desconectada', { tipo: 'info' });
  }

  if (!conta) {
    return (
      <ThemedView type="backgroundElement" style={styles.card}>
        <View style={styles.texto}>
          <ThemedText type="default">Conta e ranking</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Crie uma conta com um apelido para guardar um backup dos seus itens no servidor do ValidaJá e
            aparecer no ranking. Não pedimos e-mail nem senha.
          </ThemedText>
        </View>
        <FormField
          label="Apelido"
          placeholder="Ex.: Ana da Despensa"
          value={apelido}
          maxLength={30}
          onChangeText={(texto) => {
            setApelido(texto);
            if (erroApelido) setErroApelido(undefined);
          }}
          erro={erroApelido}
          returnKeyType="done"
          onSubmitEditing={handleCriar}
        />
        <PrimaryButton label={enviando ? 'Criando…' : 'Criar conta'} icone="person-add" disabled={enviando} onPress={handleCriar} />
        <ThemedText type="small" themeColor="textSecondary">
          Servidor: {URL_API}
        </ThemedText>
      </ThemedView>
    );
  }

  const info = STATUS[status];

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <View style={styles.texto}>
        <ThemedText type="default">Conta: {conta.apelido}</ThemedText>
        <View style={styles.status} accessible accessibilityLabel={`Situação do backup: ${info.texto}`}>
          <MaterialIcons name={info.icone} size={18} color={theme[info.cor]} />
          <ThemedText type="smallBold" themeColor={info.cor}>
            {info.texto}
          </ThemedText>
        </View>
        {ultimaSincronizacao ? (
          <ThemedText type="small" themeColor="textSecondary">
            Último envio: {formatarHorario(ultimaSincronizacao)}
            {posicao ? ` · ${posicao}º lugar no ranking` : ''}
          </ThemedText>
        ) : null}
        {status === 'erro' && mensagemErro ? (
          <ThemedText type="small" themeColor="danger">
            {mensagemErro} Confira se o servidor está ligado ({URL_API}).
          </ThemedText>
        ) : null}
        {status === 'sem-credencial' && mensagemErro ? (
          <ThemedText type="small" themeColor="danger">
            {mensagemErro}
          </ThemedText>
        ) : null}
        <ThemedText type="small" themeColor="textSecondary">
          A chave de acesso desta conta fica guardada de forma segura só neste aparelho.
        </ThemedText>
      </View>
      <PrimaryButton
        label="Sincronizar agora"
        variante="secundaria"
        icone="cloud-upload"
        disabled={status === 'sincronizando' || status === 'sem-credencial'}
        accessibilityHint="Envia todos os itens deste aparelho para o servidor"
        onPress={handleSincronizar}
      />
      <PrimaryButton
        label="Restaurar backup do servidor"
        variante="secundaria"
        icone="cloud-download"
        disabled={status === 'sem-credencial'}
        accessibilityHint="Pede confirmação e troca os itens deste aparelho pelos salvos no servidor"
        onPress={handleRestaurar}
      />
      <PrimaryButton label="Desconectar conta" variante="perigo" icone="logout" onPress={handleDesconectar} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  texto: {
    gap: Spacing.half,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
