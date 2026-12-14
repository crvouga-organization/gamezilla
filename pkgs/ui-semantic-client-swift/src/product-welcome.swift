import SwiftUI

public struct ProductWelcome: View {
  private let name: String
  private let rootID: String
  private let titleID: String

  @Environment(\.colorSchemeContrast) private var contrast
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

  public init(name: String, rootID: String, titleID: String) {
    self.name = name
    self.rootID = rootID
    self.titleID = titleID
  }

  public var body: some View {
    ViewThatFits(in: .vertical) {
      identity.fixedSize(horizontal: false, vertical: true)
      ScrollView { identity }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background { backdrop.ignoresSafeArea() }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier(rootID)
  }

  private var identity: some View {
    VStack {
      Image(decorative: "brand-mark")
        .resizable()
        .scaledToFit()
        .frame(width: 64, height: 64)
      Text(verbatim: name)
        .font(.system(.largeTitle, design: .rounded, weight: .bold))
        .multilineTextAlignment(.center)
        .foregroundStyle(Color("table-text"))
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier(titleID)
    }
    .frame(maxWidth: .infinity)
    .padding()
  }

  @ViewBuilder
  private var backdrop: some View {
    switch WelcomeBackdrop.choose(
      increasedContrast: contrast == .increased, reduceTransparency: reduceTransparency)
    {
    case .solid:
      Color("table-background")
    case .dimensional:
      LinearGradient(
        stops: [
          .init(color: Color("table-surface-elevated"), location: 0),
          .init(color: Color("table-surface"), location: 0.3),
          .init(color: Color("table-background"), location: 0.76),
        ],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
      )
    }
  }
}
