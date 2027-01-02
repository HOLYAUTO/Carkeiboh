import Foundation

/// Apple Watch で記録できる項目。iPhone 側（src/lib/watch/records.ts の WatchRecordKind）と同じ名前
enum RecordKind: String, Codable, Hashable, CaseIterable {
  case fuel
  case odometer
  case oilChange = "oil_change"

  var title: String {
    switch self {
    case .fuel: return "給油"
    case .odometer: return "走行距離"
    case .oilChange: return "オイル交換"
    }
  }

  var symbol: String {
    switch self {
    case .fuel: return "fuelpump.fill"
    case .odometer: return "gauge.with.dots.needle.67percent"
    case .oilChange: return "drop.fill"
    }
  }
}

/// iPhone から届く内容（src/lib/watch/records.ts の WatchContext）
struct WatchContext: Codable, Equatable {
  var v: Int
  var signedIn: Bool
  var vehicles: [WatchVehicle]
  var selectedId: String?
}

struct WatchVehicle: Codable, Equatable, Identifiable, Hashable {
  struct Meter: Codable, Equatable, Hashable {
    /// asOf の日のメーターの見込み（クルマの単位）
    var value: Double
    var asOf: String
    /// 1日あたりの距離（クルマの単位）
    var perDay: Double
  }

  var id: String
  var name: String
  var unit: String
  var meter: Meter?

  var unitLabel: String { unit == "mile" ? "mile" : "km" }

  /// 今日のメーターの見込み。記録が無ければ nil
  func estimatedOdo(today: String) -> Int? {
    guard let meter = meter, let from = Day.date(meter.asOf), let to = Day.date(today) else { return nil }
    let days = max(0, Calendar.tokyo.dateComponents([.day], from: from, to: to).day ?? 0)
    return Int((meter.value + meter.perDay * Double(days)).rounded())
  }
}

/// 日付は iPhone のアプリと同じく日本時間で数える
enum Day {
  private static let formatter: DateFormatter = {
    let f = DateFormatter()
    f.calendar = Calendar.tokyo
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = Calendar.tokyo.timeZone
    f.dateFormat = "yyyy-MM-dd"
    return f
  }()

  static func today() -> String { formatter.string(from: Date()) }
  static func date(_ s: String) -> Date? { formatter.date(from: s) }
}

extension Calendar {
  static let tokyo: Calendar = {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: "Asia/Tokyo") ?? .current
    return c
  }()
}

/// Apple Watch で入れた記録（src/lib/watch/records.ts の parseWatchRecord が読む形）。
/// WatchConnectivity で送れるよう、値は文字・数・真偽だけにし、無い値は入れない
struct WatchRecord: Codable, Identifiable, Equatable {
  var id: String
  var kind: RecordKind
  var vehicleId: String
  var vehicleName: String
  var date: String
  var odo: Int?
  var amountYen: Int?
  var liters: Double?
  var fullTank: Bool
  var createdAt: Date
  /// iPhone が受け取ったと返事をくれたか（まだなら、開いたときに送り直す）
  var delivered: Bool = false

  var payload: [String: Any] {
    var p: [String: Any] = [
      "id": id,
      "kind": kind.rawValue,
      "vehicleId": vehicleId,
      "date": date,
      "fullTank": fullTank,
      "createdAt": createdAt.timeIntervalSince1970 * 1000,
    ]
    if let odo = odo { p["odo"] = odo }
    if let amountYen = amountYen { p["amountYen"] = amountYen }
    if let liters = liters { p["liters"] = liters }
    return p
  }

  /// 送信待ちの一覧に出す一言
  var summary: String {
    var parts: [String] = [kind.title]
    if let amountYen = amountYen { parts.append("¥\(amountYen.formatted())") }
    if let odo = odo { parts.append("\(odo.formatted())") }
    return parts.joined(separator: " ")
  }
}
