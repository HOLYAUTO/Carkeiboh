import ExpoModulesCore
import UIKit

/// アプリの起動と同時に Apple Watch とのやりとりを始める（Apple Watch から記録が届いて裏で起こされたときも受け取れるように）
public class IjilogWatchAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    WatchBridge.shared.activate()
    return true
  }
}
