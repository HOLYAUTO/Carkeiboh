/* eslint-disable */
// ストアのスクリーンショット用（docs/store/screenshots.md）。Web では動かない通知の関数を、何もしない代わりのものにする
const real = require('expo-notifications/build/index.js');
const sub = () => ({ remove() {} });
module.exports = new Proxy(real, { get: (t, k) => {
  if (k === 'getLastNotificationResponse' || k === 'getLastNotificationResponseAsync') return async () => null;
  if (k === 'useLastNotificationResponse') return () => null;
  if (typeof k === 'string' && /Listener$/.test(k)) return sub;
  if (['getPermissionsAsync','requestPermissionsAsync'].includes(k)) return async () => ({ status: 'granted', granted: true, canAskAgain: true });
  if (['setNotificationHandler','setBadgeCountAsync','setNotificationCategoryAsync','scheduleNotificationAsync','cancelAllScheduledNotificationsAsync','cancelScheduledNotificationAsync','getAllScheduledNotificationsAsync','setNotificationChannelAsync','dismissAllNotificationsAsync'].includes(k)) return async () => [];
  return t[k];
} });
