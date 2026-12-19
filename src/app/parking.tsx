import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, View } from 'react-native';
import { recognizeTextOnDevice } from '../../modules/ijilog-ocr';
import { AppText, Button, Card, Disclosure, Field, Screen, SectionTitle } from '../components/ui';
import { withCode } from '../lib/error-codes';
import { jstDateTime } from '../lib/format';
import { openUrl } from '../lib/maps';
import { parseParkingSign, type ParkingMemo } from '../lib/parking';
import { STORAGE_KEYS } from '../lib/storage-keys';
import { spacing } from '../theme';

async function loadMemo(): Promise<ParkingMemo | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.parkingMemo);
    return raw ? (JSON.parse(raw) as ParkingMemo) : null;
  } catch {
    return null;
  }
}

async function storeMemo(memo: ParkingMemo | null) {
  if (memo) await AsyncStorage.setItem(STORAGE_KEYS.parkingMemo, JSON.stringify(memo));
  else await AsyncStorage.removeItem(STORAGE_KEYS.parkingMemo);
}

/** 停めた場所まで歩くルート（地図アプリ） */
function walkingUrl(lat: number, lng: number): string {
  return Platform.OS === 'ios'
    ? `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=w`
    : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=walking`;
}

/**
 * 駐車位置のメモ（開発構想 7章）。停めた場所（GPS）・階・柱の番号を、この端末の中だけに保存する。
 * 位置はサーバーに送らない（プライバシーポリシー 第6項・ストアの申告のとおり）。看板の写真は端末の中で読み、保存しない
 */
export default function Parking() {
  const [memo, setMemo] = useState<ParkingMemo | null>(null);
  const [floor, setFloor] = useState('');
  const [spot, setSpot] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadMemo().then((m) => {
      setMemo(m);
      setFloor(m?.floor ?? '');
      setSpot(m?.spot ?? '');
      setNote(m?.note ?? '');
    });
  }, []);

  const save = async (withPosition: boolean) => {
    setBusy(true);
    try {
      let position: Location.LocationObject | null = null;
      if (withPosition) {
        let permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted && permission.canAskAgain) permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('位置情報を使えません', withCode('停めた場所を地図で開くには、位置情報（使用中のみ）を許可してください。階・柱の番号だけでも保存できます。', 'IJ-PERM-002'), [
            { text: 'キャンセル', style: 'cancel' },
            { text: '設定を開く', onPress: () => Linking.openSettings() },
          ]);
          return;
        }
        try {
          position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        } catch {
          Alert.alert('現在地を取得できませんでした', withCode('屋内・地下では位置が取れないことがあります。階・柱の番号だけでも保存できます。', 'IJ-LOC-001'));
          return;
        }
      }
      const next: ParkingMemo = {
        latitude: position?.coords.latitude ?? (withPosition ? null : (memo?.latitude ?? null)),
        longitude: position?.coords.longitude ?? (withPosition ? null : (memo?.longitude ?? null)),
        accuracyM: position?.coords.accuracy ?? (withPosition ? null : (memo?.accuracyM ?? null)),
        savedAt: withPosition || !memo ? new Date().toISOString() : memo.savedAt,
        floor: floor.trim() || null,
        spot: spot.trim() || null,
        note: note.trim() || null,
      };
      await storeMemo(next);
      setMemo(next);
    } finally {
      setBusy(false);
    }
  };

  const readSign = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('カメラを使えません', withCode('設定でカメラの使用を許可してください。', 'IJ-PERM-001'));
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (result.canceled) return;
    const lines = await recognizeTextOnDevice(result.assets[0].uri);
    const sign = lines ? parseParkingSign(lines) : { floor: null, spot: null };
    if (!sign.floor && !sign.spot) {
      Alert.alert('読み取れませんでした', withCode('階・柱の番号の看板が、まっすぐ大きく写るように撮り直すか、手で入れてください。', 'IJ-OCR-001'));
      return;
    }
    if (sign.floor) setFloor(sign.floor);
    if (sign.spot) setSpot(sign.spot);
    Alert.alert('読み取りました', `階：${sign.floor ?? '—'}　柱・区画：${sign.spot ?? '—'}\n合っているか確かめてから保存してください。`);
  };

  const clear = async () => {
    await storeMemo(null);
    setMemo(null);
    setFloor('');
    setSpot('');
    setNote('');
  };

  const hasPosition = memo?.latitude != null && memo.longitude != null;

  return (
    <Screen>
      {memo ? (
        <Card style={{ gap: spacing.sm }}>
          <AppText variant="label">{`${jstDateTime(memo.savedAt)} に停めた場所`}</AppText>
          <AppText variant="heading">{[memo.floor, memo.spot ? `柱・区画 ${memo.spot}` : null].filter(Boolean).join('・') || '階・柱の番号なし'}</AppText>
          {memo.note && <AppText variant="caption">{memo.note}</AppText>}
          {hasPosition ? (
            <>
              <AppText variant="caption">{`位置を保存しています${memo.accuracyM != null ? `（誤差 約${Math.round(memo.accuracyM)}m）` : ''}。`}</AppText>
              <Button title="停めた場所まで歩くルート" icon="walk-outline" onPress={() => openUrl(walkingUrl(memo.latitude!, memo.longitude!))} />
            </>
          ) : (
            <AppText variant="caption">位置は保存していません。</AppText>
          )}
        </Card>
      ) : (
        <Card>
          <AppText variant="caption">停めた場所と階・柱を覚えて、あとで地図で戻れます</AppText>
        </Card>
      )}

      <SectionTitle>階・柱の番号</SectionTitle>
      <Card style={{ gap: spacing.sm }}>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Field label="階" value={floor} onChangeText={setFloor} placeholder="B2・3F" maxLength={10} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="柱・区画" value={spot} onChangeText={setSpot} placeholder="C-12" maxLength={12} />
          </View>
        </View>
        <Field label="メモ" value={note} onChangeText={setNote} placeholder="エレベーターの近く など" maxLength={60} />
        <Button title="看板を撮って読み取る" variant="secondary" icon="camera-outline" onPress={readSign} />
      </Card>

      <Button title="ここに停めた（位置も保存）" icon="location-outline" onPress={() => save(true)} loading={busy} disabled={busy} />
      <Button title="階・柱の番号だけ保存" variant="secondary" onPress={() => save(false)} disabled={busy} />
      {memo && <Button title="消す" variant="plain" onPress={clear} />}

      <AppText variant="caption">この端末の中だけに保存します</AppText>
      <Disclosure title="くわしく">
        <AppText variant="caption">
          位置・階・柱の番号は、この端末の中だけに保存し、イジログのサーバーには送りません。看板の写真は文字を読むためだけに使い、保存しません。新しく保存すると、前のメモは上書きされます。
        </AppText>
      </Disclosure>
    </Screen>
  );
}
