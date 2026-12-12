import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { IconButton } from './ui';
import { useAnnouncements } from '../lib/announcements';
import { fonts, themedStyles } from '../theme';

/** 見出しの右上に置く「通知」のボタン。未読のお知らせがあれば数を重ねる */
export function NotificationsButton() {
  const styles = useStyles();
  const unread = useAnnouncements().unread?.length ?? 0;
  const badge = unread > 99 ? '99+' : String(unread);
  return (
    <View>
      <IconButton
        icon="notifications-outline"
        label={unread > 0 ? `通知、未読のお知らせ${unread}件` : '通知'}
        onPress={() => router.push('/notifications')}
      />
      {unread > 0 && (
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    badge: {
      position: 'absolute',
      top: -6,
      right: -6,
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
      borderWidth: 2,
      borderColor: colors.background,
    },
    badgeText: { fontFamily: fonts.numMedium, fontSize: 10, lineHeight: 12, color: colors.onAccent },
  }),
);
