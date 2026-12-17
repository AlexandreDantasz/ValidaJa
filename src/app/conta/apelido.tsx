import { router } from 'expo-router';

import { FormularioApelido } from '@/components/conta-formularios';
import { ScreenContainer } from '@/components/screen-container';

export default function ApelidoScreen() {
  return (
    <ScreenContainer scroll keyboardShouldPersistTaps="handled">
      <FormularioApelido aoConcluir={() => router.back()} />
    </ScreenContainer>
  );
}
