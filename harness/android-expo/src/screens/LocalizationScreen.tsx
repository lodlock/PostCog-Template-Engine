// Screen 4: runtime language switching with host translation, and locale-specific numeric
// input (plan §4.1.4, §4.6). The app language can also be changed per app with
// `cmd locale set-app-locales` (Stage 3C); the device locale is reported here.
import React from 'react';
import { Text, View } from 'react-native';
import { createStandaloneHostContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import type { PostCogUiDefinition } from '@postcog/schemas';
import { Button, styles, useContentInsets, useHarnessState } from '../host/common';
import { MenuRow, ScreenMenu } from '../host/menu';

const TRANSLATIONS: Record<string, Record<string, string>> = {
  en: {
    'harness.loc.title': 'Language check',
    'harness.loc.name': 'Name',
    'harness.loc.amount': 'Amount (decimal)',
    'harness.loc.level': 'Level',
    'harness.loc.mode': 'Mode',
    'harness.loc.mode.a': 'Automatic',
    'harness.loc.mode.m': 'Manual',
  },
  it: {
    'harness.loc.title': 'Verifica lingua',
    'harness.loc.name': 'Nome',
    'harness.loc.amount': 'Importo (decimale)',
    'harness.loc.level': 'Livello',
    'harness.loc.mode': 'Modalità',
    'harness.loc.mode.a': 'Automatica',
    'harness.loc.mode.m': 'Manuale',
  },
};

const UI = {
  schemaVersion: '1.1.0',
  id: 'harness.localization',
  kind: 'module',
  moduleId: 'harness.localization',
  title: 'Language check',
  version: '1.0.0',
  defaults: { defaultScreenId: 's.main', presentationMode: 'advanced' },
  screens: [
    {
      id: 's.main',
      route: '/main',
      title: 'Language check',
      titleKey: 'harness.loc.title',
      children: [
        { id: 'l.name', type: 'text-input', props: { label: 'Name', labelKey: 'harness.loc.name' }, field: { stateKey: 'name', required: true } },
        { id: 'l.amount', type: 'numeric-input', props: { label: 'Amount', labelKey: 'harness.loc.amount' }, field: { stateKey: 'amount', min: -1000, max: 1000 } },
        { id: 'l.level', type: 'slider', props: { label: 'Level', labelKey: 'harness.loc.level' }, field: { stateKey: 'level', min: 0, max: 1, step: 0.1 } },
        {
          id: 'l.mode',
          type: 'select',
          props: { label: 'Mode', labelKey: 'harness.loc.mode' },
          field: {
            stateKey: 'mode',
            options: [
              { value: 'a', label: 'Automatic', labelKey: 'harness.loc.mode.a' },
              { value: 'm', label: 'Manual', labelKey: 'harness.loc.mode.m' },
            ],
          },
        },
      ],
    },
  ],
} as unknown as PostCogUiDefinition;

export function LocalizationScreen() {
  const { state, onStateChange } = useHarnessState(UI);
  const contentInsets = useContentInsets();
  const [language, setLanguage] = React.useState('en');
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.localization' }), []);
  const localization = React.useMemo(
    () => ({ language, fallbackLanguage: 'en', translate: (key: string, lang: string) => TRANSLATIONS[lang]?.[key] }),
    [language]
  );
  const deviceLocale = Intl.DateTimeFormat().resolvedOptions().locale;
  const decimalSeparator = (1.5).toLocaleString().replace(/\d/g, '');
  return (
    <View style={styles.fill}>
      <ScreenMenu>
        <MenuRow>
          <Button label="English" selected={language === 'en'} onPress={() => setLanguage('en')} />
          <Button label="Italiano" selected={language === 'it'} onPress={() => setLanguage('it')} />
        </MenuRow>
        <Text style={styles.note}>
          Device locale {deviceLocale}; decimal separator "{decimalSeparator}"; committed amount: {JSON.stringify(state.amount)}
        </Text>
      </ScreenMenu>
      <PteRenderer
        ui={UI}
        hostContext={hostContext}
        localization={localization}
        state={state}
        contentInsets={contentInsets}
        onStateChange={onStateChange}
        onDispatchAction={() => {}}
      />
    </View>
  );
}
