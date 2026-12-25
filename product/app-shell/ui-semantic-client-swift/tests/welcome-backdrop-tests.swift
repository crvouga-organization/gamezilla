import Testing

@testable import SemanticUI

@Test(arguments: [false, true], [false, true])
func simplifyWelcomeWhenRequested(contrast: Bool, transparency: Bool) {
  let chosen = WelcomeBackdrop.choose(
    increasedContrast: contrast, reduceTransparency: transparency)
  #expect((chosen == .dimensional) == (!contrast && !transparency))
}
