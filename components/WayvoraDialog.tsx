import { useEffect, useRef } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const COLORS = {
  background: '#0A0A0A',
  card: '#1C1B1A',
  cardLight: '#292725',
  silver: '#D6D0C8',
  lightSilver: '#E5DED4',
  muted: '#96918B',
  border: '#44413E',
  danger: '#CF6670',
};

export type WayvoraDialogAction = {
  label: string;
  onPress: () => void;
  destructive?: boolean;
};

type Props = {
  visible: boolean;
  title: string;
  message: string;
  onClose: () => void;
  actions?: WayvoraDialogAction[];
  variant?: 'default' | 'success' | 'error' | 'danger';
};

export default function WayvoraDialog({
  visible,
  title,
  message,
  onClose,
  actions,
  variant = 'default',
}: Props) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(14)).current;

  useEffect(() => {
    if (visible) {
      opacity.setValue(0);
      translateY.setValue(14);
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 190,
          useNativeDriver: true,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          speed: 20,
          bounciness: 4,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, opacity, translateY]);

  const dialogActions = actions?.length
    ? actions
    : [{ label: 'Got it', onPress: onClose }];

  const accentColor =
    variant === 'error' || variant === 'danger'
      ? COLORS.danger
      : variant === 'success'
        ? COLORS.lightSilver
        : COLORS.silver;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <Animated.View
          style={[
            styles.dialog,
            {
              opacity,
              transform: [{ translateY }],
            },
          ]}
        >
          <View style={[styles.accent, { backgroundColor: accentColor }]} />
          <Text style={styles.eyebrow}>WAYVORA</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>

          <View style={styles.actions}>
            {dialogActions.map((action, index) => (
              <Pressable
                key={`${action.label}-${index}`}
                onPress={action.onPress}
                style={({ pressed }) => [
                  styles.actionButton,
                  index === dialogActions.length - 1 && styles.primaryAction,
                  action.destructive && styles.destructiveAction,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.actionText,
                    index === dialogActions.length - 1 && styles.primaryActionText,
                    action.destructive && styles.destructiveActionText,
                  ]}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 26,
  },
  dialog: {
    width: '100%',
    maxWidth: 390,
    backgroundColor: COLORS.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 22,
    overflow: 'hidden',
  },
  accent: {
    height: 3,
    width: 38,
    borderRadius: 2,
    marginBottom: 19,
  },
  eyebrow: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 2,
    marginBottom: 9,
  },
  title: {
    color: COLORS.lightSilver,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  message: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 20,
    marginTop: 10,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 25,
  },
  actionButton: {
    minWidth: 88,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  primaryAction: {
    backgroundColor: COLORS.silver,
    borderColor: COLORS.silver,
  },
  destructiveAction: {
    backgroundColor: COLORS.danger,
    borderColor: COLORS.danger,
  },
  actionText: {
    color: COLORS.silver,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  primaryActionText: {
    color: COLORS.background,
  },
  destructiveActionText: {
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.72,
    transform: [{ scale: 0.98 }],
  },
});
