import SwiftUI

/// 数字を入れる画面（Apple Watch の小さな画面でも押しやすい、電卓のような並び）
struct NumberPadView: View {
  let title: String
  let unit: String
  /// 小数の桁数（0 なら整数だけ）
  let decimals: Int
  /// 整数部分の桁数の上限
  let maxDigits: Int
  let hint: String?
  let onDone: (Double?) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var text: String

  init(title: String, unit: String, decimals: Int, maxDigits: Int, initial: Double?, hint: String? = nil, onDone: @escaping (Double?) -> Void) {
    self.title = title
    self.unit = unit
    self.decimals = decimals
    self.maxDigits = maxDigits
    self.hint = hint
    self.onDone = onDone
    _text = State(initialValue: Self.format(initial, decimals: decimals))
  }

  private static func format(_ v: Double?, decimals: Int) -> String {
    guard let v = v else { return "" }
    if decimals == 0 { return String(Int(v.rounded())) }
    let s = String(format: "%.\(decimals)f", v)
    return s.replacingOccurrences(of: "\\.?0+$", with: "", options: .regularExpression)
  }

  private var value: Double? {
    guard !text.isEmpty, let v = Double(text), v > 0 else { return nil }
    return v
  }

  private func tap(_ key: String) {
    if key == "⌫" {
      if !text.isEmpty { text.removeLast() }
      return
    }
    if key == "." {
      if decimals == 0 || text.contains(".") { return }
      text = text.isEmpty ? "0." : text + "."
      return
    }
    if let dot = text.firstIndex(of: ".") {
      if text[text.index(after: dot)...].count >= decimals { return }
    } else {
      if text == "0" { text = "" }
      if text.count >= maxDigits { return }
    }
    text += key
  }

  private let rows = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], [".", "0", "⌫"]]

  var body: some View {
    GeometryReader { geo in
      let spacing: CGFloat = 3
      let header: CGFloat = hint == nil ? 26 : 38
      let keyHeight = max(20, (geo.size.height - header - spacing * 4) / 4)
      VStack(spacing: spacing) {
        VStack(spacing: 0) {
          HStack(alignment: .firstTextBaseline, spacing: 2) {
            Text(text.isEmpty ? "0" : text)
              .font(.system(size: 20, weight: .semibold, design: .rounded))
              .foregroundStyle(text.isEmpty ? Color.secondary : Color.primary)
              .lineLimit(1)
              .minimumScaleFactor(0.5)
            Text(unit).font(.footnote).foregroundStyle(.secondary)
          }
          if let hint = hint {
            Text(hint).font(.system(size: 10)).foregroundStyle(.orange).lineLimit(1).minimumScaleFactor(0.6)
          }
        }
        .frame(height: header)
        ForEach(rows, id: \.self) { row in
          HStack(spacing: spacing) {
            ForEach(row, id: \.self) { key in
              let hidden = key == "." && decimals == 0
              Button {
                tap(key)
              } label: {
                Text(key)
                  .font(.system(size: 17, weight: .medium, design: .rounded))
                  .frame(maxWidth: .infinity, maxHeight: .infinity)
                  .background(RoundedRectangle(cornerRadius: 8).fill(Color.gray.opacity(0.25)))
              }
              .buttonStyle(.plain)
              .frame(height: keyHeight)
              .disabled(hidden)
              .opacity(hidden ? 0 : 1)
            }
          }
        }
      }
    }
    .navigationTitle(title)
    .toolbar {
      ToolbarItem(placement: .confirmationAction) {
        Button("決定") {
          onDone(value)
          dismiss()
        }
      }
    }
  }
}
