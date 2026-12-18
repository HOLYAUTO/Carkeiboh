/* eslint-disable */
// ストアのスクリーンショット用（docs/store/screenshots.md）。Web では動かない課金（expo-iap）の代わり
const noop = async () => {};
const sub = () => ({ remove() {} });
module.exports = new Proxy({}, { get: (_t, k) => {
  if (k === '__esModule') return true;
  if (k === 'ErrorCode') return new Proxy({}, { get: (_a, n) => String(n) });
  if (typeof k === 'string' && /Listener$/.test(k)) return sub;
  if (k === 'useIAP') return () => ({ connected: false, products: [], subscriptions: [], fetchProducts: noop, requestPurchase: noop, finishTransaction: noop });
  return noop;
} });
