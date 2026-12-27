import React from 'react';
import { StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import AnimatedScreen from '../../components/AnimatedScreen';
import { Logo } from '../../components/Logo';
import { theme } from '../../theme';
import { InviteCodeCard } from '../../components/invite/InviteCodeCard';

export default function JoinIndexScreen() {
  return (
    <AnimatedScreen>
      <View style={styles.screen}>
        <View style={styles.header}>
          <Logo />
        </View>
        <KeyboardAwareScrollView
          // Keep the code field (and the button below it) clear of the keyboard.
          bottomOffset={theme.spacing(10)}
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <InviteCodeCard />
        </KeyboardAwareScrollView>
      </View>
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  header: {
    alignItems: 'center',
    paddingTop: theme.spacing(6),
    paddingBottom: theme.spacing(2),
    paddingHorizontal: theme.spacing(3),
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: theme.spacing(3),
    paddingBottom: theme.spacing(6),
  },
});
