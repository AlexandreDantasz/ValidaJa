import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type TextInput } from 'react-native';

import { Aviso } from '@/components/aviso';
import { CampoSenha } from '@/components/campo-senha';
import { FormField } from '@/components/form-field';
import { PrimaryButton } from '@/components/primary-button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useConta } from '@/context/conta-context';
import { useFeedback } from '@/context/feedback-context';
import { useEnvioUnico as useEnvio } from '@/hooks/use-envio-unico';
import { useTheme } from '@/hooks/use-theme';
import { ErroApi } from '@/services/api';
import { confirmar } from '@/utils/confirmar';
import {
  AJUDA_SENHA,
  APELIDO_MAX,
  AVISO_SEM_RECUPERACAO,
  contarCaracteres,
  SENHA_MAX,
  SENHA_MIN,
  validarApelido,
  validarConfirmacao,
  validarSenhaInformada,
  validarSenhaNova,
} from '@/utils/validacao-conta';

/*
 * Formulários da conta (criar, entrar, definir/trocar senha, trocar apelido).
 * A senha digitada vive só no estado local destes componentes, que some ao
 * fechar a tela: não é gravada no banco, no armazenamento seguro nem em log.
 */

interface FormularioProps {
  /** Chamado depois do sucesso (as telas fecham o modal). */
  aoConcluir: () => void;
}

const mensagemDe = (erro: unknown) =>
  erro instanceof Error ? erro.message : 'Algo deu errado. Tente de novo em instantes.';

/** Ajuda dinâmica do campo de senha nova: mostra quanto falta enquanto a pessoa digita. */
function ajudaSenhaNova(senha: string) {
  const tamanho = contarCaracteres(senha);
  if (tamanho > 0 && tamanho < SENHA_MIN) {
    const faltam = SENHA_MIN - tamanho;
    return `Faltam ${faltam} ${faltam === 1 ? 'caractere' : 'caracteres'} para o mínimo de ${SENHA_MIN}. Não use o seu apelido.`;
  }
  return AJUDA_SENHA;
}

function AvisoSemRecuperacao() {
  const theme = useTheme();
  return (
    <View style={styles.nota}>
      <MaterialIcons name="lock" size={18} color={theme.textSecondary} />
      <ThemedText type="small" themeColor="textSecondary" style={styles.notaTexto}>
        {AVISO_SEM_RECUPERACAO}
      </ThemedText>
    </View>
  );
}

function Formulario({ children }: { children: ReactNode }) {
  return <View style={styles.formulario}>{children}</View>;
}

export function FormularioCriarConta({ aoConcluir }: FormularioProps) {
  const { criarConta } = useConta();
  const { mostrarFeedback } = useFeedback();
  const { enviando, enviar } = useEnvio();
  const [apelido, setApelido] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erros, setErros] = useState<{ apelido?: string; senha?: string; confirmacao?: string }>({});
  const [erroGeral, setErroGeral] = useState<string>();
  const campoSenha = useRef<TextInput>(null);
  const campoConfirmacao = useRef<TextInput>(null);

  const limparErro = (campo: keyof typeof erros) => {
    if (erros[campo]) setErros((atuais) => ({ ...atuais, [campo]: undefined }));
    setErroGeral(undefined);
  };

  function aoCriar() {
    const novos = {
      apelido: validarApelido(apelido),
      senha: validarSenhaNova(senha, apelido),
      confirmacao: validarConfirmacao(senha, confirmacao),
    };
    setErros(novos);
    setErroGeral(undefined);
    if (novos.apelido || novos.senha || novos.confirmacao) return;

    return enviar(async () => {
      try {
        await criarConta(apelido, senha);
      } catch (erro) {
        if (erro instanceof ErroApi && erro.status === 409) setErros({ apelido: erro.message });
        else setErroGeral(mensagemDe(erro));
        return;
      }
      mostrarFeedback(`Conta criada. Seus itens serão salvos no servidor, ${apelido.trim()}.`);
      aoConcluir();
    });
  }

  return (
    <Formulario>
      <FormField
        label="Apelido"
        placeholder="Ex.: Ana da Despensa"
        ajuda={`É como você aparece no ranking e o que usa para entrar. De 2 a ${APELIDO_MAX} caracteres.`}
        value={apelido}
        maxLength={APELIDO_MAX}
        autoComplete="username-new"
        textContentType="username"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => campoSenha.current?.focus()}
        onChangeText={(texto) => {
          setApelido(texto);
          limparErro('apelido');
        }}
        erro={erros.apelido}
      />
      <CampoSenha
        ref={campoSenha}
        label="Senha"
        tipo="nova"
        ajuda={ajudaSenhaNova(senha)}
        value={senha}
        maxLength={SENHA_MAX}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => campoConfirmacao.current?.focus()}
        onChangeText={(texto) => {
          setSenha(texto);
          limparErro('senha');
        }}
        erro={erros.senha}
      />
      <CampoSenha
        ref={campoConfirmacao}
        label="Confirmar senha"
        tipo="nova"
        value={confirmacao}
        maxLength={SENHA_MAX}
        returnKeyType="done"
        onSubmitEditing={aoCriar}
        onChangeText={(texto) => {
          setConfirmacao(texto);
          limparErro('confirmacao');
        }}
        erro={erros.confirmacao}
      />
      <AvisoSemRecuperacao />
      {erroGeral ? <Aviso tom="perigo" mensagem={erroGeral} urgente /> : null}
      <PrimaryButton
        label={enviando ? 'Criando conta…' : 'Criar conta'}
        icone="person-add"
        disabled={enviando}
        onPress={aoCriar}
      />
    </Formulario>
  );
}

export function FormularioEntrar({ aoConcluir }: FormularioProps) {
  const { entrar, restaurarBackup } = useConta();
  const { mostrarFeedback } = useFeedback();
  const { enviando, enviar } = useEnvio();
  const [apelido, setApelido] = useState('');
  const [senha, setSenha] = useState('');
  const [erros, setErros] = useState<{ apelido?: string; senha?: string }>({});
  const [erroGeral, setErroGeral] = useState<string>();
  const campoSenha = useRef<TextInput>(null);

  /** Depois de entrar: traz o backup da conta, perguntando antes se isso apagar itens do aparelho. */
  async function decidirBackup(itensNoServidor: number, itensNoAparelho: number) {
    const boasVindas = `Você entrou como ${apelido.trim()}.`;
    if (itensNoServidor === 0) {
      mostrarFeedback(`${boasVindas} Os itens deste aparelho serão salvos na sua conta.`);
      return;
    }
    if (itensNoServidor < 0) {
      mostrarFeedback(`${boasVindas} Não deu para consultar o backup agora; escolha em Ajustes quais itens manter.`, {
        tipo: 'info',
      });
      return;
    }
    if (itensNoAparelho > 0) {
      const substituir = await confirmar({
        titulo: 'Trazer os itens da sua conta?',
        mensagem: `Sua conta tem ${textoItens(itensNoServidor)} salvos. Eles vão substituir ${
          itensNoAparelho === 1 ? 'o item' : `os ${itensNoAparelho} itens`
        } que estão neste aparelho.`,
        rotuloConfirmar: 'Substituir',
        destrutivo: true,
      });
      if (!substituir) {
        mostrarFeedback(`${boasVindas} Nada foi alterado; escolha em Ajustes quais itens manter.`, { tipo: 'info' });
        return;
      }
    }
    try {
      const total = await restaurarBackup();
      mostrarFeedback(`${boasVindas} ${textoItens(total)} ${total === 1 ? 'restaurado' : 'restaurados'} da sua conta.`);
    } catch {
      mostrarFeedback(`${boasVindas} Não deu para baixar o backup; tente de novo em Ajustes.`, { tipo: 'erro' });
    }
  }

  function aoEntrar() {
    const novos = {
      apelido: apelido.trim() ? undefined : 'Digite seu apelido.',
      senha: validarSenhaInformada(senha),
    };
    setErros(novos);
    setErroGeral(undefined);
    if (novos.apelido || novos.senha) return;

    return enviar(async () => {
      let pendencia;
      try {
        pendencia = await entrar(apelido, senha);
      } catch (erro) {
        setErroGeral(mensagemDe(erro));
        return;
      }
      setSenha('');
      await decidirBackup(pendencia.itensNoServidor, pendencia.itensNoAparelho);
      aoConcluir();
    });
  }

  return (
    <Formulario>
      <FormField
        label="Apelido"
        value={apelido}
        maxLength={APELIDO_MAX}
        autoComplete="username"
        textContentType="username"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => campoSenha.current?.focus()}
        onChangeText={(texto) => {
          setApelido(texto);
          setErros((atuais) => ({ ...atuais, apelido: undefined }));
          setErroGeral(undefined);
        }}
        erro={erros.apelido}
      />
      <CampoSenha
        ref={campoSenha}
        label="Senha"
        tipo="atual"
        value={senha}
        maxLength={SENHA_MAX}
        returnKeyType="go"
        onSubmitEditing={aoEntrar}
        onChangeText={(texto) => {
          setSenha(texto);
          setErros((atuais) => ({ ...atuais, senha: undefined }));
          setErroGeral(undefined);
        }}
        erro={erros.senha}
      />
      {erroGeral ? <Aviso tom="perigo" mensagem={erroGeral} urgente /> : null}
      <PrimaryButton
        label={enviando ? 'Entrando…' : 'Entrar'}
        icone="login"
        disabled={enviando}
        onPress={aoEntrar}
      />
      <ThemedText type="small" themeColor="textSecondary">
        Esqueceu a senha? Não há recuperação por e-mail: sem ela, não é possível entrar nesta conta. Você pode criar
        uma conta nova.
      </ThemedText>
    </Formulario>
  );
}

export function FormularioSenha({ aoConcluir }: FormularioProps) {
  const { conta, temSenha, definirSenha } = useConta();
  const { mostrarFeedback } = useFeedback();
  const { enviando, enviar } = useEnvio();
  // Sem certeza (null), pede a senha atual: é o caso mais seguro.
  const trocando = temSenha !== false;
  const [senhaAtual, setSenhaAtual] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erros, setErros] = useState<{ senhaAtual?: string; novaSenha?: string; confirmacao?: string }>({});
  const [erroGeral, setErroGeral] = useState<string>();
  const campoNova = useRef<TextInput>(null);
  const campoConfirmacao = useRef<TextInput>(null);

  const limparErro = (campo: keyof typeof erros) => {
    if (erros[campo]) setErros((atuais) => ({ ...atuais, [campo]: undefined }));
    setErroGeral(undefined);
  };

  function aoSalvar() {
    const novos = {
      senhaAtual: trocando ? validarSenhaInformada(senhaAtual, 'a senha atual') : undefined,
      novaSenha: validarSenhaNova(novaSenha, conta?.apelido ?? ''),
      confirmacao: validarConfirmacao(novaSenha, confirmacao),
    };
    setErros(novos);
    setErroGeral(undefined);
    if (novos.senhaAtual || novos.novaSenha || novos.confirmacao) return;

    return enviar(async () => {
      try {
        await definirSenha(trocando ? { senhaAtual, novaSenha } : { novaSenha });
      } catch (erro) {
        if (trocando && erro instanceof ErroApi && erro.status === 401) setErros({ senhaAtual: erro.message });
        else setErroGeral(mensagemDe(erro));
        return;
      }
      mostrarFeedback(
        trocando
          ? 'Senha alterada'
          : 'Senha definida. Agora você pode entrar em outro aparelho com seu apelido e senha.',
      );
      aoConcluir();
    });
  }

  return (
    <Formulario>
      {trocando ? null : (
        <ThemedText type="small">
          Com uma senha, você entra na conta {conta ? `"${conta.apelido}" ` : ''}em outro aparelho e recupera o backup
          dos seus itens se perder este.
        </ThemedText>
      )}
      {trocando ? (
        <CampoSenha
          label="Senha atual"
          tipo="atual"
          value={senhaAtual}
          maxLength={SENHA_MAX}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => campoNova.current?.focus()}
          onChangeText={(texto) => {
            setSenhaAtual(texto);
            limparErro('senhaAtual');
          }}
          erro={erros.senhaAtual}
        />
      ) : null}
      <CampoSenha
        ref={campoNova}
        label="Nova senha"
        tipo="nova"
        ajuda={ajudaSenhaNova(novaSenha)}
        value={novaSenha}
        maxLength={SENHA_MAX}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => campoConfirmacao.current?.focus()}
        onChangeText={(texto) => {
          setNovaSenha(texto);
          limparErro('novaSenha');
        }}
        erro={erros.novaSenha}
      />
      <CampoSenha
        ref={campoConfirmacao}
        label="Confirmar nova senha"
        tipo="nova"
        value={confirmacao}
        maxLength={SENHA_MAX}
        returnKeyType="done"
        onSubmitEditing={aoSalvar}
        onChangeText={(texto) => {
          setConfirmacao(texto);
          limparErro('confirmacao');
        }}
        erro={erros.confirmacao}
      />
      <AvisoSemRecuperacao />
      {erroGeral ? <Aviso tom="perigo" mensagem={erroGeral} urgente /> : null}
      <PrimaryButton
        label={enviando ? 'Salvando…' : trocando ? 'Trocar senha' : 'Definir senha'}
        icone="lock"
        disabled={enviando}
        onPress={aoSalvar}
      />
    </Formulario>
  );
}

export function FormularioApelido({ aoConcluir }: FormularioProps) {
  const { conta, trocarApelido } = useConta();
  const { mostrarFeedback } = useFeedback();
  const { enviando, enviar } = useEnvio();
  const [apelido, setApelido] = useState(conta?.apelido ?? '');
  const [erro, setErro] = useState<string>();
  const [erroGeral, setErroGeral] = useState<string>();

  function aoSalvar() {
    const invalido =
      validarApelido(apelido) ?? (apelido.trim() === conta?.apelido ? 'Esse já é o seu apelido.' : undefined);
    setErro(invalido);
    setErroGeral(undefined);
    if (invalido) return;

    return enviar(async () => {
      try {
        await trocarApelido(apelido);
      } catch (falha) {
        // Apelido recusado pelo servidor fica no campo; falha de rede ou de acesso, num aviso geral.
        if (falha instanceof ErroApi && (falha.status === 409 || falha.status === 400)) setErro(falha.message);
        else setErroGeral(mensagemDe(falha));
        return;
      }
      mostrarFeedback(`Apelido alterado para ${apelido.trim()}`);
      aoConcluir();
    });
  }

  return (
    <Formulario>
      <FormField
        label="Novo apelido"
        ajuda={`É como você aparece no ranking e o que usa para entrar. De 2 a ${APELIDO_MAX} caracteres.`}
        value={apelido}
        maxLength={APELIDO_MAX}
        autoComplete="username-new"
        textContentType="username"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={aoSalvar}
        onChangeText={(texto) => {
          setApelido(texto);
          setErro(undefined);
          setErroGeral(undefined);
        }}
        erro={erro}
      />
      {erroGeral ? <Aviso tom="perigo" mensagem={erroGeral} urgente /> : null}
      <PrimaryButton
        label={enviando ? 'Salvando…' : 'Salvar apelido'}
        icone="badge"
        disabled={enviando}
        onPress={aoSalvar}
      />
    </Formulario>
  );
}

function textoItens(total: number) {
  return `${total} ${total === 1 ? 'item' : 'itens'}`;
}

const styles = StyleSheet.create({
  formulario: {
    gap: Spacing.four,
  },
  nota: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  notaTexto: {
    flex: 1,
  },
});
