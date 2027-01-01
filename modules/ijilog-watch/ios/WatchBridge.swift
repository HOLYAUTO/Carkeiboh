import Foundation
import WatchConnectivity

/// Apple Watch とのやりとり。アプリの起動時（裏で起こされたときも）から受け取れるよう、起動と同時に始める。
/// - Apple Watch で入れた記録は「受け取った記録」として端末に覚え、JS が保存し終えたら消す（保存できるまで失わない）
/// - JS が作ったクルマの一覧（JSON）と、保存し終えた記録の ID を、Apple Watch に渡す
final class WatchBridge: NSObject, WCSessionDelegate {
  static let shared = WatchBridge()

  private let inboxKey = "ijilog.watch.inbox"
  private let doneKey = "ijilog.watch.done"
  private let contextKey = "ijilog.watch.context"
  /// Apple Watch に返す「保存し終えた記録」の数。送った記録が保存されたかを Apple Watch で消し込むのに使う
  private let doneLimit = 50
  private let queue = DispatchQueue(label: "app.ijilog.watch")

  /// 記録が届いたときに呼ぶ（モジュールが JS にイベントを送る）
  var onInbox: (() -> Void)?

  private var session: WCSession? {
    WCSession.isSupported() ? WCSession.default : nil
  }

  func activate() {
    guard let session = session, session.delegate == nil else { return }
    session.delegate = self
    session.activate()
  }

  // MARK: 受け取った記録

  /// 受け取ってまだ保存していない記録（古い順）
  func inbox() -> [[String: Any]] {
    queue.sync { readInbox() }
  }

  /// 保存し終えた（または保存しないと決めた）記録を消し、Apple Watch に伝える
  func finish(ids: [String]) {
    queue.sync {
      let remove = Set(ids)
      writeInbox(readInbox().filter { !remove.contains(($0["id"] as? String) ?? "") })
      var done = UserDefaults.standard.stringArray(forKey: doneKey) ?? []
      done.removeAll { remove.contains($0) }
      done.append(contentsOf: ids)
      UserDefaults.standard.set(Array(done.suffix(doneLimit)), forKey: doneKey)
    }
    pushContext()
  }

  private func readInbox() -> [[String: Any]] {
    guard let data = UserDefaults.standard.data(forKey: inboxKey),
          let list = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [[String: Any]]
    else { return [] }
    return list
  }

  private func writeInbox(_ list: [[String: Any]]) {
    if let data = try? PropertyListSerialization.data(fromPropertyList: list, format: .binary, options: 0) {
      UserDefaults.standard.set(data, forKey: inboxKey)
    }
  }

  private func receive(_ record: [String: Any]) {
    guard let id = record["id"] as? String, !id.isEmpty else { return }
    let added: Bool = queue.sync {
      // 同じ記録が2回届いても（送り直し）1件だけにする。保存し終えたものも受け取らない
      let done = UserDefaults.standard.stringArray(forKey: doneKey) ?? []
      var list = readInbox()
      if done.contains(id) || list.contains(where: { ($0["id"] as? String) == id }) { return false }
      var r = record
      r["receivedAt"] = Date().timeIntervalSince1970 * 1000
      list.append(r)
      writeInbox(list)
      return true
    }
    if added { onInbox?() } else { pushContext() }
  }

  // MARK: Apple Watch に渡す内容

  /// JS が作った内容（クルマの一覧など）を覚えて、Apple Watch に渡す
  func setContext(_ json: String) {
    UserDefaults.standard.set(json, forKey: contextKey)
    pushContext()
  }

  private func pushContext() {
    guard let session = session, session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
    var context: [String: Any] = ["done": UserDefaults.standard.stringArray(forKey: doneKey) ?? []]
    if let json = UserDefaults.standard.string(forKey: contextKey) { context["context"] = json }
    try? session.updateApplicationContext(context)
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    if activationState == .activated { pushContext() }
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  /// Apple Watch を付け替えたときは、新しい Apple Watch とつなぎ直す
  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    pushContext()
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
    receive(message)
    replyHandler(["received": true])
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    receive(message)
  }

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
    receive(userInfo)
  }
}
