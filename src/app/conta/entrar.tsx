import { router } from 'expo-router';

import { FormularioEntrar } from '@/components/conta-formularios';
import { ScreenContainer } from '@/components/screen-container';

export default function EntrarScreen() {
  return (
    <ScreenContainer scroll keyboardShouldPersistTaps="handled">
      <FormularioEntrar aoConcluir={() => router.back()} />
    </ScreenContainer>
  );
}
