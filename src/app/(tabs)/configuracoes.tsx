import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { ContaCard } from '@/components/conta-card';
import { PrimaryButton } from '@/components/primary-button';
import { ScreenContainer } from '@/components/screen-container';
import { ScreenHeader } from '@/components/screen-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { useFeedback } from '@/context/feedback-context';
import { useItems } from '@/context/items-context';
import {
  MAX_DIAS_ANTECEDENCIA as MAX_DIAS,
  MIN_DIAS_ANTECEDENCIA as MIN_DIAS,
  useLembretes,
} from '@/context/lembretes-context';
import { useTheme } from '@/hooks/use-theme';
import { confirmar } from '@/utils/confirmar';

function textoDias(dias: number) {
  return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

interface BotaoStepperProps {
  icone: 'remove' | 'add';
  disabled: boolean;
  onPress: () => void;
}

function BotaoStepper({ icone, disabled, onPress }: BotaoStepperProps) {
  const theme = useTheme();

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      // O stepper inteiro é exposto ao leitor de tela como um único controle
      // ajustável; os botões servem apenas ao toque.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      accessibilityRole="button"
      accessibilityLabel={icone === 'add' ? 'Aumentar' : 'Diminuir'}
      style={({ pressed }) => [
        styles.stepperButton,
        {
          backgroundColor: pressed ? theme.border : theme.backgroundSelected,
          opacity: disabled ? 0.4 : 1,
        },
      ]}>
      <MaterialIcons name={icone} size={24} color={theme.text} />
    </Pressable>
  );
}

interface AvisoPermissaoProps {
  ativos: boolean;
  permissao: ReturnType<typeof useLembretes>['permissao'];
  erro: string | null;
  aoPermitir: () => void;
}

/** Explica por que os lembretes não vão chegar (permissão, plataforma ou falha) e oferece a saída. */
function AvisoPermissao({ ativos, permissao, erro, aoPermitir }: AvisoPermissaoProps) {
  const theme = useTheme();
  let mensagem: string | null = null;
  if (permissao === 'indisponivel') {
    mensagem = 'Os lembretes funcionam só no app para Android e iOS (no navegador não há notificações).';
  } else if (ativos && permissao === 'negada') {
    mensagem = 'As notificações estão bloqueadas para o ValidaJá. Libere nos ajustes do sistema para receber os lembretes.';
  } else if (ativos && permissao === 'nao-perguntada') {
    mensagem = 'Permita as notificações para receber os lembretes.';
  } else if (erro) {
    mensagem = erro;
  }
  if (!mensagem) return null;

  const podeAgir = ativos && (permissao === 'negada' || permissao === 'nao-perguntada');

  return (
    <ThemedView type="backgroundElement" style={styles.card} accessibilityLiveRegion="polite">
      <View style={styles.aviso}>
        <MaterialIcons name="notifications-off" size={22} color={theme.warning} />
        <ThemedText type="small" style={styles.avisoTexto}>
          {mensagem}
        </ThemedText>
      </View>
      {podeAgir ? (
        <PrimaryButton
          label={permissao === 'negada' ? 'Abrir ajustes do sistema' : 'Permitir notificações'}
          variante="secundaria"
          icone="notifications-active"
          onPress={aoPermitir}
        />
      ) : null}
    </ThemedView>
  );
}

export default function ConfiguracoesScreen() {
  const theme = useTheme();
  const { restaurarDadosExemplo } = useItems();
  const { mostrarFeedback } = useFeedback();
  const {
    ativos: notificacoesAtivas,
    diasAntecedencia,
    permissao,
    agendados,
    erro: erroLembretes,
    alternarAtivos,
    alterarDias,
    pedirPermissao,
    abrirAjustesDoSistema,
  } = useLembretes();

  // A preferência vive no estado global (LembretesProvider), que também reagenda as notificações.
  async function alternarNotificacoes() {
    const resultado = await alternarAtivos();
    if (resultado === 'permissao-negada') {
      mostrarFeedback('Permissão de notificações negada. Libere nos ajustes do sistema.', {
        tipo: 'erro',
        acao: { rotulo: 'Abrir ajustes', aoPressionar: abrirAjustesDoSistema },
      });
    } else if (resultado === 'indisponivel') {
      mostrarFeedback('Notificações não estão disponíveis nesta plataforma.', { tipo: 'info' });
    }
  }

  async function permitirNotificacoes() {
    const estado = await pedirPermissao();
    if (estado !== 'concedida') abrirAjustesDoSistema();
  }

  const diminuir = () => alterarDias(-1);
  const aumentar = () => alterarDias(1);

  async function restaurarExemplos() {
    const confirmado = await confirmar({
      titulo: 'Restaurar dados de exemplo?',
      mensagem: 'Todos os itens e o histórico atuais serão apagados e substituídos pelos itens de exemplo.',
      rotuloConfirmar: 'Restaurar',
      destrutivo: true,
    });
    if (!confirmado) return;

    try {
      await restaurarDadosExemplo();
      mostrarFeedback('Dados de exemplo restaurados');
    } catch {
      mostrarFeedback('Não foi possível restaurar os dados. Tente novamente.', { tipo: 'erro' });
    }
  }

  return (
    <ScreenContainer scroll tipo="aba">
      <ScreenHeader titulo="Ajustes" subtitulo="Lembretes, conta e dados do aplicativo." />

      {/* A linha inteira alterna o switch: alvo de toque muito maior que o próprio switch. */}
      <Pressable
        onPress={alternarNotificacoes}
        accessibilityRole="switch"
        accessibilityLabel="Lembretes de validade"
        accessibilityHint="Avisar antes de um item vencer"
        accessibilityState={{ checked: notificacoesAtivas }}
        style={({ pressed }) => [
          styles.card,
          styles.linha,
          { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement },
        ]}>
        <View style={styles.linhaTexto}>
          <ThemedText type="default">Lembretes de validade</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {notificacoesAtivas ? 'Ativados — você será avisado antes de um item vencer' : 'Desativados'}
          </ThemedText>
          {notificacoesAtivas && permissao === 'concedida' ? (
            <ThemedText type="small" themeColor="textSecondary">
              {agendados === 1 ? '1 lembrete agendado' : `${agendados} lembretes agendados`} no aparelho
            </ThemedText>
          ) : null}
        </View>
        {/* O toque é tratado pela linha inteira; o Switch é só o indicador visual. */}
        <View
          pointerEvents="none"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          <Switch
            value={notificacoesAtivas}
            trackColor={{ true: theme.primary, false: theme.border }}
          />
        </View>
      </Pressable>

      <AvisoPermissao
        ativos={notificacoesAtivas}
        permissao={permissao}
        erro={erroLembretes}
        aoPermitir={permitirNotificacoes}
      />

      <ThemedView
        type="backgroundElement"
        style={[styles.card, { opacity: notificacoesAtivas ? 1 : 0.5 }]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Antecedência do aviso"
        accessibilityHint={
          notificacoesAtivas
            ? 'Deslize para cima ou para baixo para ajustar quantos dias antes do vencimento avisar'
            : 'Indisponível: ative os lembretes para ajustar'
        }
        accessibilityState={{ disabled: !notificacoesAtivas }}
        accessibilityValue={{
          min: MIN_DIAS,
          max: MAX_DIAS,
          now: diasAntecedencia,
          text: `${textoDias(diasAntecedencia)} antes`,
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(evento) => {
          if (!notificacoesAtivas) return;
          if (evento.nativeEvent.actionName === 'increment') aumentar();
          if (evento.nativeEvent.actionName === 'decrement') diminuir();
        }}>
        <View style={styles.linhaTexto}>
          <ThemedText type="default">Antecedência do aviso</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Quantos dias antes do vencimento avisar
          </ThemedText>
        </View>

        <View style={styles.stepper}>
          <BotaoStepper
            icone="remove"
            disabled={!notificacoesAtivas || diasAntecedencia <= MIN_DIAS}
            onPress={diminuir}
          />
          <ThemedText type="subtitle" style={styles.stepperValor}>
            {diasAntecedencia}
          </ThemedText>
          <BotaoStepper
            icone="add"
            disabled={!notificacoesAtivas || diasAntecedencia >= MAX_DIAS}
            onPress={aumentar}
          />
        </View>
        <ThemedText type="small" themeColor="textSecondary" style={styles.centro}>
          {textoDias(diasAntecedencia)} antes do vencimento
        </ThemedText>
      </ThemedView>

      <ContaCard />

      <ThemedView type="backgroundElement" style={styles.card}>
        <View style={styles.linhaTexto}>
          <ThemedText type="default">Dados do aplicativo</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Os itens e estas preferências ficam salvos no banco de dados do aparelho.
          </ThemedText>
        </View>
        <PrimaryButton
          label="Restaurar dados de exemplo"
          variante="perigo"
          icone="restore"
          accessibilityHint="Pede confirmação, apaga os itens atuais e recria os itens de exemplo"
          onPress={restaurarExemplos}
        />
      </ThemedView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  linha: {
    minHeight: MinTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  linhaTexto: {
    gap: Spacing.half,
    flexShrink: 1,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.four,
  },
  stepperButton: {
    width: MinTouchTarget + Spacing.two,
    height: MinTouchTarget + Spacing.two,
    borderRadius: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValor: {
    minWidth: 48,
    textAlign: 'center',
  },
  centro: {
    textAlign: 'center',
  },
  aviso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  avisoTexto: {
    flexShrink: 1,
  },
});
