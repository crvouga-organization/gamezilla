import SemanticUI
import SwiftUI

struct RootView: View {
  var body: some View {
    ProductWelcome(
      name: ProductIdentity.displayName,
      rootID: AccessibilityID.root,
      titleID: AccessibilityID.title)
  }
}

#Preview {
  RootView()
}
