import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState, type Ref } from 'react';
import { Pressable, StyleSheet, type TextInput, type TextInputProps } from 'react-native';

import { FormField } from '@/components/form-field';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface CampoSenhaProps
  extends Omit<TextInputProps, 'secureTextEntry' | 'autoComplete' | 'textContentType' | 'autoCapitalize' | 'autoCorrect'> {
  label: string;
  /** `nova`: criar ou trocar a senha (o gerenciador de senhas sugere uma forte); `atual`: entrar ou confirmar a atual. */
  tipo: 'nova' | 'atual';
  erro?: string;
  ajuda?: string;
  ref?: Ref<TextInput>;
}

/**
 * Campo de senha: texto oculto, botão de mostrar/ocultar com alvo de 48dp
 * (Fitts) e rótulo acessível que muda com o estado, sem correção automática
 * nem maiúscula automática, e com as dicas de preenchimento certas para os
 * gerenciadores de senha do Android e do iOS.
 *
 * O valor fica só no estado do formulário que usa o campo: nada aqui grava a
 * senha em lugar algum.
 */
export function CampoSenha({ tipo, ...rest }: CampoSenhaProps) {
  const theme = useTheme();
  const [visivel, setVisivel] = useState(false);

  return (
    <FormField
      {...rest}
      secureTextEntry={!visivel}
      autoComplete={tipo === 'nova' ? 'new-password' : 'current-password'}
      textContentType={tipo === 'nova' ? 'newPassword' : 'password'}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      acessorio={
        <Pressable
          onPress={() => setVisivel((atual) => !atual)}
          accessibilityRole="button"
          accessibilityLabel={visivel ? `Ocultar ${rest.label.toLowerCase()}` : `Mostrar ${rest.label.toLowerCase()}`}
          hitSlop={Spacing.one}
          style={({ pressed }) => [
            styles.botao,
            { backgroundColor: pressed ? theme.backgroundSelected : 'transparent' },
          ]}>
          <MaterialIcons name={visivel ? 'visibility-off' : 'visibility'} size={22} color={theme.textSecondary} />
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  botao: {
    width: MinTouchTarget,
    height: MinTouchTarget,
    borderRadius: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
