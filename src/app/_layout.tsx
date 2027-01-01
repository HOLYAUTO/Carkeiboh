import { Saira_400Regular } from '@expo-google-fonts/saira/400Regular';
import { Saira_500Medium } from '@expo-google-fonts/saira/500Medium';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LockOverlay } from '../components/LockOverlay';
import { ErrorView, Loading } from '../components/ui';
import { useAppLockGate } from '../lib/app-lock';
import { AuthProvider, useAuth } from '../lib/auth';
import { useBillingListener } from '../lib/billing';
import { usePlan, useVehicle } from '../lib/data';
import { useQuickActions } from '../lib/quick-actions';
import { useWatchSync } from '../lib/watch/sync';
import { useVehicleFromLink, useWidgetSync } from '../lib/widget/sync';
// スタンドの出入りの見張り（TaskManager.defineTask）は起動の最初に定義する
import '../lib/fuel-geofence';
import { fonts, ThemeProvider, useColors, useTheme } from '../theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// アプリを前面に戻したときに、古くなったデータ（お知らせ・記録など）を読み直す。
// React Native では react-query が画面の前面・背面を知らないため、AppState を伝える
focusManager.setEventListener((handleFocus) => {
  if (Platform.OS === 'web') return undefined;
  const sub = AppState.addEventListener('change', (state) => handleFocus(state === 'active'));
  return () => sub.remove();
});

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

export default function RootLayout() {
  // 日本語フォントは1ウェイトで約2MBあるため、使う太さ（400・500・600）だけ読み込む
  const [fontsLoaded] = useFonts({
    [fonts.regular]: require('@expo-google-fonts/m-plus-2/400Regular/MPLUS2_400Regular.ttf'),
    [fonts.medium]: require('@expo-google-fonts/m-plus-2/500Medium/MPLUS2_500Medium.ttf'),
    [fonts.semibold]: require('@expo-google-fonts/m-plus-2/600SemiBold/MPLUS2_600SemiBold.ttf'),
    [fonts.num]: Saira_400Regular,
    [fonts.numMedium]: Saira_500Medium,
  });

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <ThemedStatusBar />
            {fontsLoaded ? <RootNavigator /> : null}
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function ThemedStatusBar() {
  const { isDark } = useTheme();
  return <StatusBar style={isDark ? 'light' : 'dark'} />;
}

function RootNavigator() {
  const colors = useColors();
  const { session, loading } = useAuth();
  const vehicle = useVehicle();
  const plan = usePlan();
  const signedIn = !!session;
  const hasVehicle = !!vehicle.data;
  // プランを読めなかったときは、残すクルマの選択を求めずに進める（ほかの画面でも上限は DB が守る）
  const checkingVehicle = signedIn && (vehicle.isPending || (hasVehicle && plan.isPending));
  // 複数台プランの期限が切れて上限を超えているときは、残すクルマを選ぶまでほかの画面に進めない
  const mustChooseVehicle = signedIn && hasVehicle && plan.data?.mustChooseVehicle === true;
  // いま入れない画面にいたときの行き先。指定しないと Expo Router は「名前のいちばん短い画面」（plan）へ送るため、
  // 複数台プランの期限が切れたときに、残すクルマを選ぶ画面ではなく「戻る」の無い複数台プランの画面から出られなくなった（2026-12-02）
  const home = !signedIn ? '/login' : !hasVehicle ? '/onboarding' : mustChooseVehicle ? '/keep-vehicle' : '/';
  // 端末の顔・指紋の認証でアプリをロックする（設定で入れた端末だけ）。ロック中も画面の状態は残し、上から覆う
  const lock = useAppLockGate(signedIn);
  useBillingListener();
  useQuickActions();
  // ホーム画面・ロック画面のウィジェット（iPhone）
  useWidgetSync();
  // Apple Watch で入れた記録の保存と、Apple Watch に渡すクルマの一覧
  useWatchSync();
  useVehicleFromLink();

  useEffect(() => {
    if (!loading && !checkingVehicle) SplashScreen.hideAsync().catch(() => {});
  }, [loading, checkingVehicle]);

  // ログアウトしたら前のアカウントの情報を残さない
  useEffect(() => {
    if (!signedIn) queryClient.clear();
  }, [signedIn]);

  if (loading || checkingVehicle || lock.checking) return <Loading />;
  // 通信エラーを「車両なし」と取り違えて初回設定に進ませない
  if (signedIn && vehicle.isError) {
    return <ErrorView message="読み込めませんでした。通信状態を確認してください。" error={vehicle.error} code="IJ-NET-001" onRetry={() => vehicle.refetch()} />;
  }

  return (
    <View style={{ flex: 1 }}>
    <Stack
      screenOptions={({ navigation }) => ({
        headerTintColor: colors.accentText,
        headerTitleStyle: { fontFamily: fonts.semibold, color: colors.text },
        // 入力ミスに気づいたらすぐ1つ前に戻れるよう、左上に「戻る」を文字付きで出し、
        // iOS は画面のどこからでも右へスワイプして戻れるようにする（Android は端末の戻る操作）
        headerBackButtonDisplayMode: 'default',
        headerBackTitle: '戻る',
        fullScreenGestureEnabled: true,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
        contentStyle: { backgroundColor: colors.background },
        // iOS 26 では、見出しを出さない画面（タブ）の上に重ねた画面で、標準の「戻る」を押しても
        // 何も起きないことがある（2026-11-07 報告。設定・お知らせ・記録などすべての画面）。
        // 標準の「戻る」を使わず、見出しのボタンから JS で1つ前に戻す。入力途中の確認（usePreventRemove）もこれで必ず出る
        ...(Platform.OS === 'ios'
          ? {
              unstable_headerLeftItems: ({ canGoBack }: { canGoBack?: boolean }) =>
                canGoBack
                  ? [
                      {
                        type: 'button' as const,
                        label: '‹ 戻る',
                        accessibilityLabel: '戻る',
                        labelStyle: { fontFamily: fonts.regular, fontSize: 17 },
                        tintColor: colors.accentText,
                        onPress: () => navigation.goBack(),
                      },
                    ]
                  : [],
            }
          : {}),
      })}
    >
      <Stack.Protected guard={!signedIn} redirectTo={home}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !hasVehicle} redirectTo={home}>
        <Stack.Screen name="onboarding" options={{ title: 'クルマの登録', headerBackVisible: false }} />
      </Stack.Protected>
      <Stack.Protected guard={mustChooseVehicle} redirectTo={home}>
        <Stack.Screen name="keep-vehicle" options={{ title: '残すクルマを選ぶ', headerBackVisible: false }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && hasVehicle && !mustChooseVehicle} redirectTo={home}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="records/new" options={{ title: '記録する' }} />
        <Stack.Screen name="records/index" options={{ title: '記録の一覧' }} />
        <Stack.Screen name="records/[id]" options={{ title: '記録の編集' }} />
        <Stack.Screen name="records/fuel-statement" options={{ title: '掛けカードの明細から登録' }} />
        <Stack.Screen name="records/receipts" options={{ title: '写真で記録' }} />
        <Stack.Screen name="notifications" options={{ title: '通知' }} />
        <Stack.Screen name="settings/vehicle" options={{ title: '車両情報と周期' }} />
        <Stack.Screen name="settings/units" options={{ title: '距離の単位（km・mile）' }} />
        <Stack.Screen name="settings/deadlines" options={{ title: '車検・点検・保険の期限' }} />
        <Stack.Screen name="settings/odometer" options={{ title: '走行距離とメーター交換' }} />
        <Stack.Screen name="settings/appearance" options={{ title: '画面の色' }} />
        <Stack.Screen name="settings/tax-report" options={{ title: '確定申告用のまとめ' }} />
        <Stack.Screen name="settings/certificate" options={{ title: '車検証' }} />
        <Stack.Screen name="fuel-detect" options={{ title: '給油の記録のしかた' }} />
        <Stack.Screen name="parking" options={{ title: '駐車位置のメモ' }} />
        <Stack.Screen name="drive" options={{ title: '休憩の案内' }} />
        <Stack.Screen name="settings/recurring" options={{ title: '決まった支出' }} />
        <Stack.Screen name="consumables/index" options={{ title: '消耗品・空気圧' }} />
        <Stack.Screen name="consumables/[item]" options={{ title: '消耗品' }} />
        <Stack.Screen name="tire-storage/index" options={{ title: 'タイヤの保管' }} />
        <Stack.Screen name="tire-storage/edit" options={{ title: 'タイヤの保管の記録' }} />
        <Stack.Screen name="settings/symptoms" options={{ title: '気になる症状' }} />
        <Stack.Screen name="reports/health" options={{ title: '愛車の健康診断' }} />
        <Stack.Screen name="reports/purchase-compare" options={{ title: '購入前の維持費の比較' }} />
        <Stack.Screen name="settings/celebrations" options={{ title: 'お祝い・記念日' }} />
        <Stack.Screen name="family/index" options={{ title: '家族で共有' }} />
        <Stack.Screen name="emergency/index" options={{ title: '緊急時の連絡先' }} />
        <Stack.Screen name="emergency/edit" options={{ title: '連絡先の登録' }} />
        <Stack.Screen name="settings/security" options={{ title: 'アプリのロック' }} />
        <Stack.Screen name="settings/passkeys" options={{ title: 'パスキー（試験中）' }} />
        <Stack.Screen name="settings/staff-invite" options={{ title: '運営スタッフの招待コード' }} />
        <Stack.Screen name="announcements/index" options={{ title: 'お知らせ' }} />
        <Stack.Screen name="announcements/[id]" options={{ title: 'お知らせ' }} />
        <Stack.Screen name="admin/announcements/index" options={{ title: 'お知らせの管理' }} />
        <Stack.Screen name="admin/announcements/[id]" options={{ title: 'お知らせの編集' }} />
        <Stack.Screen name="admin/sponsors/index" options={{ title: 'スポンサー広告の管理' }} />
        <Stack.Screen name="admin/sponsors/[id]" options={{ title: '広告の編集' }} />
        <Stack.Screen name="admin/shops/index" options={{ title: '掲載店の管理' }} />
        <Stack.Screen name="admin/shops/[id]" options={{ title: '掲載店の編集' }} />
        <Stack.Screen name="admin/shop-applications/index" options={{ title: '掲載の申し込み' }} />
        <Stack.Screen name="admin/shop-applications/[id]" options={{ title: '申し込みの審査' }} />
        <Stack.Screen name="admin/staff/index" options={{ title: '運営スタッフの管理' }} />
        <Stack.Screen name="vehicles/index" options={{ title: 'クルマの切り替え・追加' }} />
        <Stack.Screen name="vehicles/new" options={{ title: 'クルマを追加' }} />
        <Stack.Screen name="vehicles/release" options={{ title: 'クルマを手放す' }} />
        <Stack.Screen name="vehicles/past/index" options={{ title: '過去に所有したクルマ' }} />
        <Stack.Screen name="vehicles/past/[id]" options={{ title: '過去のクルマの記録' }} />
        <Stack.Screen name="share" options={{ title: 'アプリを紹介する' }} />
        <Stack.Screen name="shops/[id]" options={{ title: '整備工場' }} />
        <Stack.Screen name="shops/apply" options={{ title: '掲載の申し込み' }} />
        {/* 下から出す画面は「キャンセル」で閉じるので、左上に「戻る」を出さない */}
        <Stack.Screen name="ledra/scan" options={{ title: 'QRコードを読み取る', presentation: 'modal', unstable_headerLeftItems: () => [] }} />
        <Stack.Screen name="ledra/consent" options={{ title: '整備工場との連携' }} />
      </Stack.Protected>
      {/* 残すクルマを選ぶ画面からも開けるよう、別にしておく（最初に開く画面にならないよう最後に置く） */}
      <Stack.Protected guard={signedIn && hasVehicle} redirectTo={home}>
        <Stack.Screen name="plan" options={{ title: '複数台プラン' }} />
      </Stack.Protected>
      {/* 自分のクルマを登録していない人（家族のクルマだけを使う人）も、初回登録の画面から参加できるように */}
      <Stack.Protected guard={signedIn} redirectTo={home}>
        <Stack.Screen name="family/join" options={{ title: '招待コードで参加する' }} />
      </Stack.Protected>
    </Stack>
    {lock.locked && <LockOverlay onUnlock={lock.unlock} />}
    </View>
  );
}
