import { router } from 'expo-router';

import { FormularioCriarConta } from '@/components/conta-formularios';
import { ScreenContainer } from '@/components/screen-container';

export default function CriarContaScreen() {
  return (
    <ScreenContainer scroll keyboardShouldPersistTaps="handled">
      <FormularioCriarConta aoConcluir={() => router.back()} />
    </ScreenContainer>
  );
}
