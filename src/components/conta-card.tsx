import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Aviso } from '@/components/aviso';
import { PrimaryButton } from '@/components/primary-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MinTouchTarget, Spacing, type ThemeColor } from '@/constants/theme';
import { useConta } from '@/context/conta-context';
import { useFeedback } from '@/context/feedback-context';
import { useTheme } from '@/hooks/use-theme';
import { URL_API } from '@/services/api';
import { confirmar } from '@/utils/confirmar';

type NomeIcone = ComponentProps<typeof MaterialIcons>['name'];

const STATUS: Record<string, { texto: string; icone: NomeIcone; cor: ThemeColor }> = {
  sincronizado: { texto: 'Backup em dia', icone: 'cloud-done', cor: 'success' },
  sincronizando: { texto: 'Sincronizando…', icone: 'cloud-sync', cor: 'textSecondary' },
  erro: { texto: 'Servidor indisponível', icone: 'cloud-off', cor: 'danger' },
  'sem-credencial': { texto: 'Conta sem acesso', icone: 'cloud-off', cor: 'danger' },
  desconectado: { texto: 'Sem conta', icone: 'cloud-off', cor: 'textSecondary' },
  pendente: { texto: 'Backup em espera: escolha abaixo', icone: 'pause-circle-outline', cor: 'attention' },
};

function formatarHorario(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
}

const textoItens = (total: number) => `${total} ${total === 1 ? 'item' : 'itens'}`;

interface LinhaAcaoProps {
  icone: NomeIcone;
  rotulo: string;
  dica: string;
  onPress: () => void;
}

/** Linha de ajuste (estilo lista de Ajustes do sistema): alvo de 48dp na largura toda, com seta indicando que abre outra tela. */
function LinhaAcao({ icone, rotulo, dica, onPress }: LinhaAcaoProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      accessibilityHint={dica}
      style={({ pressed }) => [styles.linhaAcao, { backgroundColor: pressed ? theme.backgroundSelected : 'transparent' }]}>
      <MaterialIcons name={icone} size={22} color={theme.primary} />
      <ThemedText type="default" style={styles.linhaAcaoTexto}>
        {rotulo}
      </ThemedText>
      <MaterialIcons name="chevron-right" size={22} color={theme.textSecondary} />
    </Pressable>
  );
}

/**
 * Conta no back-end próprio do ValidaJá: criar ou entrar (abrem telas
 * próprias), estado da sincronização, pendências (senha, escolha do backup),
 * ajustes da conta e saída. Cada estado tem uma única ação principal
 * (botão preenchido); sair fica por último, longe dela.
 */
export function ContaCard() {
  const theme = useTheme();
  const { mostrarFeedback } = useFeedback();
  const {
    conta,
    status,
    ultimaSincronizacao,
    posicao,
    mensagemErro,
    temSenha,
    restauracaoPendente,
    sincronizar,
    restaurarBackup,
    manterItensDoAparelho,
    sair,
  } = useConta();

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
      // O título repete o rótulo do botão tocado (escolha pendente ou restauração comum).
      titulo: restauracaoPendente ? 'Trazer os itens da conta?' : 'Restaurar backup do servidor?',
      mensagem: 'Os itens deste aparelho serão substituídos pelos itens salvos na sua conta.',
      rotuloConfirmar: restauracaoPendente ? 'Substituir' : 'Restaurar',
      destrutivo: true,
    });
    if (!confirmado) return;
    try {
      const total = await restaurarBackup();
      mostrarFeedback(`${textoItens(total)} ${total === 1 ? 'restaurado' : 'restaurados'} do servidor`);
    } catch {
      mostrarFeedback('Não foi possível baixar o backup. Tente de novo.', { tipo: 'erro' });
    }
  }

  async function handleManterDoAparelho() {
    const confirmado = await confirmar({
      titulo: 'Manter os itens deste aparelho?',
      mensagem:
        restauracaoPendente && restauracaoPendente.itensNoServidor > 0
          ? `Os ${textoItens(restauracaoPendente.itensNoServidor)} salvos na sua conta serão apagados e trocados pelos itens deste aparelho.`
          : 'O backup salvo na sua conta será trocado pelos itens deste aparelho.',
      rotuloConfirmar: 'Manter os deste aparelho',
      destrutivo: true,
    });
    if (!confirmado) return;
    manterItensDoAparelho();
    mostrarFeedback('Os itens deste aparelho serão salvos na sua conta');
  }

  async function handleSair() {
    const opcoes =
      temSenha === false
        ? {
            titulo: 'Sair sem definir uma senha?',
            mensagem:
              'Sua conta não tem senha. Se sair agora, ela ficará inacessível para sempre: não será possível entrar de novo nem recuperar o backup e a pontuação. Os itens continuam neste aparelho. Toque em Cancelar e defina uma senha antes de sair.',
            rotuloConfirmar: 'Sair e perder a conta',
          }
        : status === 'sem-credencial'
          ? {
              titulo: 'Sair desta conta?',
              mensagem:
                'Este aparelho não tem mais acesso a ela. Os itens continuam no aparelho. Depois, entre com seu apelido e senha ou crie uma conta nova.',
              rotuloConfirmar: 'Sair',
            }
          : {
              titulo: 'Sair da conta?',
              mensagem: `Os itens continuam neste aparelho, mas deixam de ser enviados ao servidor. Para voltar, entre com seu apelido e senha.${
                temSenha === null ? ' Se você nunca definiu uma senha, não será possível voltar.' : ''
              }`,
              rotuloConfirmar: 'Sair',
            };
    const confirmado = await confirmar({ ...opcoes, destrutivo: true });
    if (!confirmado) return;
    await sair();
    mostrarFeedback('Você saiu da conta', { tipo: 'info' });
  }

  if (!conta) {
    return (
      <ThemedView type="backgroundElement" style={styles.card}>
        <View style={styles.texto}>
          <ThemedText type="default">Conta e ranking</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Com uma conta, seus itens ficam guardados no servidor do ValidaJá e você aparece no ranking. Só pedimos um
            apelido e uma senha, sem e-mail.
          </ThemedText>
        </View>
        <PrimaryButton
          label="Criar conta"
          icone="person-add"
          accessibilityHint="Abre o formulário de apelido e senha"
          onPress={() => router.push('/conta/criar')}
        />
        <PrimaryButton
          label="Já tenho conta: entrar"
          variante="secundaria"
          icone="login"
          accessibilityHint="Entra com apelido e senha e traz o backup dos seus itens"
          onPress={() => router.push('/conta/entrar')}
        />
        <ThemedText type="small" themeColor="textSecondary">
          Servidor: {URL_API}
        </ThemedText>
      </ThemedView>
    );
  }

  const info = STATUS[restauracaoPendente ? 'pendente' : status];
  const semAcesso = status === 'sem-credencial';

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
        {semAcesso && mensagemErro ? (
          <ThemedText type="small" themeColor="danger">
            {mensagemErro}
          </ThemedText>
        ) : null}
      </View>

      {restauracaoPendente ? (
        <Aviso
          tom="atencao"
          icone="sync-problem"
          titulo="Escolha quais itens manter"
          mensagem={
            restauracaoPendente.itensNoServidor < 0
              ? 'Não deu para consultar o backup da sua conta ao entrar. Até você escolher, nada é enviado ao servidor.'
              : `Sua conta tem ${textoItens(restauracaoPendente.itensNoServidor)} salvos e este aparelho tem ${textoItens(
                  restauracaoPendente.itensNoAparelho,
                )}. Até você escolher, nada é enviado ao servidor.`
          }>
          <PrimaryButton
            label="Trazer os itens da conta"
            icone="cloud-download"
            accessibilityHint="Pede confirmação e troca os itens deste aparelho pelos salvos na conta"
            onPress={handleRestaurar}
          />
          <PrimaryButton
            label="Manter os deste aparelho"
            variante="secundaria"
            icone="smartphone"
            accessibilityHint="Pede confirmação e troca o backup da conta pelos itens deste aparelho"
            onPress={handleManterDoAparelho}
          />
        </Aviso>
      ) : temSenha === false ? (
        <Aviso
          tom="atencao"
          icone="lock-open"
          titulo="Defina uma senha para não perder sua conta"
          mensagem="Sem senha, você não consegue entrar em outro aparelho nem recuperar o backup se perder este. Não há recuperação por e-mail.">
          <PrimaryButton
            label="Definir senha"
            icone="lock"
            accessibilityHint="Abre o formulário para criar a senha da conta"
            onPress={() => router.push('/conta/senha')}
          />
        </Aviso>
      ) : null}

      {restauracaoPendente ? null : (
        <>
          <PrimaryButton
            label="Sincronizar agora"
            variante="secundaria"
            icone="cloud-upload"
            disabled={status === 'sincronizando' || semAcesso}
            accessibilityHint="Envia todos os itens deste aparelho para o servidor"
            onPress={handleSincronizar}
          />
          <PrimaryButton
            label="Restaurar backup do servidor"
            variante="secundaria"
            icone="cloud-download"
            disabled={semAcesso}
            accessibilityHint="Pede confirmação e troca os itens deste aparelho pelos salvos no servidor"
            onPress={handleRestaurar}
          />
        </>
      )}

      {semAcesso ? null : (
        <View style={[styles.lista, { borderColor: theme.border }]}>
          <LinhaAcao
            icone="badge"
            rotulo="Trocar apelido"
            dica="Abre o formulário do novo apelido"
            onPress={() => router.push('/conta/apelido')}
          />
          {temSenha ? (
            <LinhaAcao
              icone="password"
              rotulo="Trocar senha"
              dica="Pede a senha atual e a nova"
              onPress={() => router.push('/conta/senha')}
            />
          ) : null}
        </View>
      )}

      <ThemedText type="small" themeColor="textSecondary">
        A chave de acesso desta conta fica guardada de forma segura só neste aparelho. A senha não é guardada aqui.
      </ThemedText>

      <View style={styles.separadorPerigo}>
        <PrimaryButton label="Sair da conta" variante="perigo" icone="logout" onPress={handleSair} />
      </View>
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
  lista: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  linhaAcao: {
    minHeight: MinTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.one,
    borderRadius: Spacing.two,
  },
  linhaAcaoTexto: {
    flex: 1,
  },
  separadorPerigo: {
    // Distância extra entre a saída (destrutiva) e as demais ações (Fitts: difícil de tocar sem querer).
    marginTop: Spacing.three,
  },
});
