import SwiftUI

/// 記録を入れる画面（給油・走行距離・オイル交換）。日付は今日
struct RecordFormView: View {
  let kind: RecordKind
  let vehicle: WatchVehicle
  @EnvironmentObject private var store: WatchStore

  @State private var amount: Int?
  @State private var liters: Double?
  @State private var odo: Int?
  @State private var fullTank = true
  @State private var editing: Field?

  enum Field: Identifiable {
    case amount, liters, odo
    var id: Self { self }
  }

  private var estimate: Int? { vehicle.estimatedOdo(today: Day.today()) }

  /// 走行距離だけ・オイル交換は走行距離が、給油は金額が要る
  private var canSend: Bool {
    switch kind {
    case .fuel: return amount != nil
    case .odometer, .oilChange: return odo != nil
    }
  }

  var body: some View {
    List {
      if kind == .fuel {
        fieldRow("金額", value: amount.map { "¥\($0.formatted())" }, required: true, field: .amount)
        fieldRow("給油量", value: liters.map { "\(litersText($0))L" }, required: false, field: .liters)
      }
      if kind == .oilChange {
        fieldRow("走行距離", value: odo.map { "\($0.formatted())\(vehicle.unitLabel)" }, required: true, field: .odo)
        fieldRow("金額", value: amount.map { "¥\($0.formatted())" }, required: false, field: .amount)
      }
      if kind == .odometer {
        fieldRow("走行距離", value: odo.map { "\($0.formatted())\(vehicle.unitLabel)" }, required: true, field: .odo)
      }
      if kind == .fuel {
        fieldRow("走行距離", value: odo.map { "\($0.formatted())\(vehicle.unitLabel)" }, required: false, field: .odo)
        Toggle("満タン", isOn: $fullTank)
      }
      Section {
        Button {
          store.send(kind: kind, vehicle: vehicle, odo: odo, amountYen: amount, liters: liters, fullTank: fullTank)
          store.path = [.sent]
        } label: {
          Label("記録する", systemImage: "checkmark")
            .frame(maxWidth: .infinity)
        }
        .disabled(!canSend)
      } footer: {
        Text("\(vehicle.name)・今日の記録として、iPhone のイジログに保存します。")
      }
    }
    .navigationTitle(kind.title)
    .sheet(item: $editing) { field in
      NavigationStack {
        pad(field)
      }
    }
  }

  @ViewBuilder
  private func pad(_ field: Field) -> some View {
      switch field {
      case .amount:
        NumberPadView(title: "金額", unit: "円", decimals: 0, maxDigits: 7, initial: amount.map { Double($0) }) { amount = $0.map { Int($0) } }
      case .liters:
        NumberPadView(title: "給油量", unit: "L", decimals: 2, maxDigits: 3, initial: liters) { liters = $0 }
      case .odo:
        // メーターの見込みを最初に出しておく。メーターを見て直してから「決定」する
        NumberPadView(title: "走行距離", unit: vehicle.unitLabel, decimals: 0, maxDigits: 7, initial: (odo ?? estimate).map { Double($0) }, hint: odo == nil && estimate != nil ? "見込み。メーターの数字に直してください" : nil) {
          odo = $0.map { Int($0) }
        }
      }
  }

  private func fieldRow(_ title: String, value: String?, required: Bool, field: Field) -> some View {
    Button {
      editing = field
    } label: {
      VStack(alignment: .leading, spacing: 2) {
        Text(required ? title : "\(title)（任意）")
          .font(.footnote)
          .foregroundStyle(.secondary)
        Text(value ?? "入れる")
          .foregroundStyle(value == nil ? Color.accentColor : Color.primary)
      }
    }
  }

  private func litersText(_ v: Double) -> String {
    v == v.rounded() ? String(Int(v)) : String(format: "%.2f", v).replacingOccurrences(of: "0+$", with: "", options: .regularExpression)
  }
}
