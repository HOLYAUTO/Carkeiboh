/**
 * Apple Watch のイジログ（記録する・通知を受ける）。@bacons/apple-targets が、ストア用ビルドの Xcode プロジェクトに足す。
 * iPhone とのやりとりは WatchConnectivity（iPhone 側は modules/ijilog-watch と src/lib/watch）
 * @type {import('@bacons/apple-targets/app.plugin').Config}
 */
module.exports = {
  type: 'watch',
  name: 'IjilogWatch',
  displayName: 'イジログ',
  // iPhone のアプリの ID（app.ijilog）の後ろに付ける
  bundleIdentifier: '.watchkitapp',
  icon: '../../assets/icon.png',
  deploymentTarget: '10.0',
  colors: { $accent: '#e60012' },
  frameworks: ['WatchConnectivity', 'UserNotifications'],
};
