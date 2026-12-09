/**
 * アプリの入り口。Expo Router の画面に加えて、Android のウィジェットを裏で描く処理を登録する
 * （react-native-android-widget。アプリを開いていなくても Android が呼ぶため、画面より前に登録する）。
 */
import 'expo-router/entry';
import { Platform } from 'react-native';

if (Platform.OS === 'android') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { registerWidgetTaskHandler } = require('react-native-android-widget') as typeof import('react-native-android-widget');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { widgetTaskHandler } = require('./src/widgets/android/task-handler') as typeof import('./src/widgets/android/task-handler');
  registerWidgetTaskHandler(widgetTaskHandler);
}
