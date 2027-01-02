/** 端末（AsyncStorage）に覚えておく値のキー。同じキーを別々の場所で書かないよう、ここだけで決める */
export const STORAGE_KEYS = {
  theme: 'ijilog.theme',
  selectedVehicleId: 'ijilog.selectedVehicleId',
  /** アプリのロック（'on' / 'off'） */
  appLock: 'ijilog.appLock',
  /** 給油を記録した時刻。立ち寄りのあいだに記録していたら通知しない */
  lastFuelSavedAt: 'ijilog.lastFuelSavedAt',
  fuelDetectMode: 'ijilog.fuelDetectMode',
  fuelPromptDismissed: 'ijilog.fuelPromptDismissed',
  fuelVisitNotified: 'ijilog.fuelVisit.notified',
  /** 後ろに区画のキーを付ける */
  fuelStationsTilePrefix: 'ijilog.fuelStations.',
  /** 後ろにスタンドの ID を付ける */
  fuelVisitEnterPrefix: 'ijilog.fuelVisit.enter.',
  /** 後ろにクルマの ID を付ける。ホームの「車検証を入れませんか」を閉じた（'1'） */
  certificatePromptDismissedPrefix: 'ijilog.certificatePromptDismissed.',
  /** ホームの「通知がオフになっています」で「あとで」を押した時刻（ミリ秒） */
  pushPromptSnoozedAt: 'ijilog.pushPromptSnoozedAt',
  /** 駐車位置のメモ（端末の中だけ。サーバーに送らない） */
  parkingMemo: 'ijilog.parkingMemo',
  /** 休憩の案内：今の運転（始めた時刻・予約した通知。端末の中だけ） */
  driveSession: 'ijilog.driveSession',
  /** ウィジェットの材料（クルマごとの次の予定・今月の維持費・お知らせ）。アプリとウィジェットのあいだだけで使う */
  widgetSnapshots: 'ijilog.widgetSnapshots',
  /** Apple Watch に渡すメーターの見込み（クルマごと）。読み込んだことのあるクルマの分を覚えておく */
  watchMeters: 'ijilog.watchMeters',
  /** この端末でパスキーを登録したか（'1'）。ログインの画面に「パスキーでログイン」を出すかに使う */
  passkeyOnDevice: 'ijilog.passkeyOnDevice',
} as const;
