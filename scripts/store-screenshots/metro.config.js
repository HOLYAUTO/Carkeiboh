/* eslint-disable */
// ストアのスクリーンショット用（docs/store/screenshots.md）。作業用のコピーにだけ置く。リポジトリ直下の設定ではない
// Web で動かない部品（課金・通知の一部）を、何もしない代わりのものに差し替える
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');
const config = getDefaultConfig(__dirname);
const prev = config.resolver.resolveRequest;
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (platform === 'web' && name === 'expo-notifications' && !ctx.originModulePath.includes('web-shims')) {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'web-shims/expo-notifications.js') };
  }
  if (platform === 'web' && name === 'expo-iap') return { type: 'sourceFile', filePath: path.join(__dirname, 'web-shims/expo-iap.js') };
  return (prev || ctx.resolveRequest)(ctx, name, platform);
};
module.exports = config;
