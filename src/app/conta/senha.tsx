import { router, Stack } from 'expo-router';

import { FormularioSenha } from '@/components/conta-formularios';
import { ScreenContainer } from '@/components/screen-container';
import { useConta } from '@/context/conta-context';

export default function SenhaScreen() {
  const { temSenha } = useConta();

  return (
    <ScreenContainer scroll keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: temSenha === false ? 'Definir senha' : 'Trocar senha' }} />
      <FormularioSenha aoConcluir={() => router.back()} />
    </ScreenContainer>
  );
}
