import SwiftUI

/// はじめの画面：クルマ・記録する項目・iPhone で保存待ちの記録
struct ContentView: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    NavigationStack(path: $store.path) {
      content
        .navigationTitle("イジログ")
        .navigationDestination(for: Route.self) { route in
          switch route {
          case .form(let kind):
            if let vehicle = store.vehicle {
              RecordFormView(kind: kind, vehicle: vehicle)
            } else {
              MessageView(symbol: "iphone", text: "iPhone のイジログを開いてください。")
            }
          case .sent:
            SentView()
          }
        }
    }
  }

  @ViewBuilder
  private var content: some View {
    if let context = store.context {
      if !context.signedIn {
        MessageView(symbol: "person.crop.circle.badge.questionmark", text: "iPhone のイジログでログインしてください。")
      } else if let vehicle = store.vehicle {
        List {
          if store.vehicles.count > 1 {
            Section {
              NavigationLink {
                VehiclePickerView()
              } label: {
                Label(vehicle.name, systemImage: "car.fill")
              }
            }
          } else {
            Section {
              Label(vehicle.name, systemImage: "car.fill")
            }
          }
          Section("記録する") {
            ForEach(RecordKind.allCases, id: \.self) { kind in
              NavigationLink(value: Route.form(kind)) {
                Label(kind.title, systemImage: kind.symbol)
              }
            }
          }
          if !store.outbox.isEmpty {
            Section {
              ForEach(store.outbox) { record in
                VStack(alignment: .leading, spacing: 2) {
                  Text(record.summary)
                  Text(record.vehicleName).font(.footnote).foregroundStyle(.secondary)
                }
              }
            } header: {
              Text("iPhone に保存待ち")
            } footer: {
              Text("iPhone のイジログを開くと保存されます。")
            }
          }
        }
      } else {
        MessageView(symbol: "car", text: "iPhone のイジログでクルマを登録してください。")
      }
    } else {
      MessageView(symbol: "iphone", text: "iPhone のイジログを開くと、ここで記録できるようになります。")
    }
  }
}

/// クルマを選ぶ（複数台のとき）
struct VehiclePickerView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    List(store.vehicles) { v in
      Button {
        store.selectedId = v.id
        dismiss()
      } label: {
        HStack {
          Text(v.name)
          Spacer()
          if v.id == store.vehicle?.id {
            Image(systemName: "checkmark").foregroundStyle(Color.accentColor)
          }
        }
      }
    }
    .navigationTitle("クルマ")
  }
}

/// 記録を送ったあと
struct SentView: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    VStack(spacing: 10) {
      Image(systemName: "checkmark.circle.fill")
        .font(.system(size: 44))
        .foregroundStyle(.green)
      Text("記録しました")
        .font(.headline)
      Text("iPhone のイジログに保存されます。")
        .font(.footnote)
        .multilineTextAlignment(.center)
        .foregroundStyle(.secondary)
      Button("OK") { store.path = [] }
    }
    .navigationBarBackButtonHidden(true)
  }
}

struct MessageView: View {
  let symbol: String
  let text: String

  var body: some View {
    VStack(spacing: 8) {
      Image(systemName: symbol).font(.title2)
      Text(text)
        .multilineTextAlignment(.center)
        .font(.footnote)
    }
    .padding()
  }
}
