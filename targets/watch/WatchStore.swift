import Foundation
import SwiftUI
import WatchConnectivity

/// 画面の行き先（記録の入力・送ったあと）
enum Route: Hashable {
  case form(RecordKind)
  case sent
}

/// iPhone とのやりとりと、Apple Watch に覚えておく内容。
/// - iPhone から：クルマの一覧・メーターの見込み（context）と、iPhone で保存し終えた記録の ID（done）
/// - iPhone へ：入れた記録。iPhone が起きていればすぐ送り（sendMessage）、届かなければ順番待ちで送る（transferUserInfo）
final class WatchStore: NSObject, ObservableObject, WCSessionDelegate {
  static let shared = WatchStore()

  @Published private(set) var context: WatchContext?
  @Published var selectedId: String? {
    didSet { UserDefaults.standard.set(selectedId, forKey: Keys.selected) }
  }
  /// iPhone でまだ保存されていない記録
  @Published private(set) var outbox: [WatchRecord] = []
  @Published var path: [Route] = []

  private enum Keys {
    static let context = "ijilog.watch.context"
    static let selected = "ijilog.watch.selected"
    static let outbox = "ijilog.watch.outbox"
  }

  override init() {
    super.init()
    if let json = UserDefaults.standard.string(forKey: Keys.context) { context = Self.decode(json) }
    selectedId = UserDefaults.standard.string(forKey: Keys.selected)
    if let data = UserDefaults.standard.data(forKey: Keys.outbox), let list = try? JSONDecoder().decode([WatchRecord].self, from: data) {
      outbox = list
    }
  }

  func activate() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    if session.delegate == nil {
      session.delegate = self
      session.activate()
    }
  }

  // MARK: クルマ

  var vehicles: [WatchVehicle] { context?.vehicles ?? [] }

  /// 選んでいるクルマ。Apple Watch で選んだものが無ければ、iPhone で選んでいるクルマ
  var vehicle: WatchVehicle? {
    vehicles.first { $0.id == selectedId } ?? vehicles.first { $0.id == context?.selectedId } ?? vehicles.first
  }

  // MARK: 送る

  func send(kind: RecordKind, vehicle: WatchVehicle, odo: Int?, amountYen: Int?, liters: Double?, fullTank: Bool) {
    let record = WatchRecord(
      id: UUID().uuidString.lowercased(),
      kind: kind,
      vehicleId: vehicle.id,
      vehicleName: vehicle.name,
      date: Day.today(),
      odo: odo,
      amountYen: amountYen,
      liters: liters,
      fullTank: fullTank,
      createdAt: Date()
    )
    outbox.append(record)
    saveOutbox()
    deliver(record)
  }

  private func deliver(_ record: WatchRecord) {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated else { return }
    if session.isReachable {
      session.sendMessage(record.payload, replyHandler: { [weak self] _ in
        self?.markDelivered(record.id)
      }, errorHandler: { _ in
        // 届かなかったら、順番待ちで送る（iPhone が受け取れるようになったら届く）
        session.transferUserInfo(record.payload)
      })
    } else {
      session.transferUserInfo(record.payload)
    }
  }

  /// 受け取ったと返事の無い記録を送り直す（iPhone は同じ記録を2回受け取らない）
  private func resendUndelivered() {
    let session = WCSession.default
    let waiting = Set(session.outstandingUserInfoTransfers.compactMap { $0.userInfo["id"] as? String })
    for record in outbox where !record.delivered && !waiting.contains(record.id) {
      deliver(record)
    }
  }

  private func markDelivered(_ id: String) {
    DispatchQueue.main.async {
      guard let i = self.outbox.firstIndex(where: { $0.id == id }) else { return }
      self.outbox[i].delivered = true
      self.saveOutbox()
    }
  }

  private func saveOutbox() {
    if let data = try? JSONEncoder().encode(outbox) { UserDefaults.standard.set(data, forKey: Keys.outbox) }
  }

  // MARK: 受け取る

  private static func decode(_ json: String) -> WatchContext? {
    guard let data = json.data(using: .utf8) else { return nil }
    return try? JSONDecoder().decode(WatchContext.self, from: data)
  }

  private func apply(_ applicationContext: [String: Any]) {
    let json = applicationContext["context"] as? String
    let done = Set(applicationContext["done"] as? [String] ?? [])
    DispatchQueue.main.async {
      if let json = json, let context = Self.decode(json) {
        self.context = context
        UserDefaults.standard.set(json, forKey: Keys.context)
        // ログアウトしたら、前のアカウントの記録を残さない
        if !context.signedIn { self.outbox.removeAll() }
      }
      if !done.isEmpty { self.outbox.removeAll { done.contains($0.id) } }
      self.saveOutbox()
    }
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    guard activationState == .activated else { return }
    apply(session.receivedApplicationContext)
    DispatchQueue.main.async { self.resendUndelivered() }
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    apply(applicationContext)
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    if session.isReachable { DispatchQueue.main.async { self.resendUndelivered() } }
  }

  func session(_ session: WCSession, didFinish userInfoTransfer: WCSessionUserInfoTransfer, error: Error?) {
    if error == nil, let id = userInfoTransfer.userInfo["id"] as? String { markDelivered(id) }
  }
}
