import SwiftUI
import UserNotifications

/// Apple Watch のイジログ。できることは「記録する」と「通知を受ける」の2つ。
/// 通知は iPhone のイジログの通知がそのまま Apple Watch に届く（iPhone がロック中のとき）。
/// 「給油しましたか？」の通知を押したら、給油の記録の画面を開く
@main
struct IjilogWatchApp: App {
  @StateObject private var store = WatchStore.shared
  private static let notifications = NotificationHandler()

  init() {
    WatchStore.shared.activate()
    UNUserNotificationCenter.current().delegate = Self.notifications
  }

  var body: some Scene {
    WindowGroup {
      ContentView()
        .environmentObject(store)
    }
  }
}

final class NotificationHandler: NSObject, UNUserNotificationCenterDelegate {
  /// アプリを開いているあいだに届いた通知も、ふつうに出す
  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .list, .sound])
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    defer { completionHandler() }
    guard response.actionIdentifier == UNNotificationDefaultActionIdentifier else { return }
    // iPhone で作った通知は userInfo に、サーバーからのプッシュ通知は userInfo["body"] に中身がある（expo-notifications）
    let info = response.notification.request.content.userInfo
    let data = (info["body"] as? [String: Any]) ?? (info as? [String: Any]) ?? [:]
    if data["kind"] as? String == "fuel_visit" {
      DispatchQueue.main.async {
        WatchStore.shared.path = [.form(.fuel)]
      }
    }
  }
}
