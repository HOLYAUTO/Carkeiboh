import ExpoModulesCore
import WatchConnectivity

/// Apple Watch のイジログとのやりとり（src/lib/watch）
public class IjilogWatchModule: Module {
  public func definition() -> ModuleDefinition {
    Name("IjilogWatch")

    Events("onInbox")

    OnCreate {
      WatchBridge.shared.activate()
      WatchBridge.shared.onInbox = { [weak self] in
        self?.sendEvent("onInbox", [:])
      }
    }

    OnDestroy {
      WatchBridge.shared.onInbox = nil
    }

    /// この iPhone が Apple Watch とつなげるか（iPad などは false）
    Function("isSupported") { () -> Bool in
      WCSession.isSupported()
    }

    /// Apple Watch に渡す内容（JSON の文字）
    Function("setContext") { (json: String) in
      WatchBridge.shared.setContext(json)
    }

    /// 受け取ってまだ保存していない記録
    Function("getInbox") { () -> [[String: Any]] in
      WatchBridge.shared.inbox()
    }

    /// 保存し終えた記録を消す
    Function("finish") { (ids: [String]) in
      WatchBridge.shared.finish(ids: ids)
    }
  }
}
