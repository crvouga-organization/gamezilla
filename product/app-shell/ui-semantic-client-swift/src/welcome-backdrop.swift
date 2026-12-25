enum WelcomeBackdrop: Equatable {
  case solid
  case dimensional

  static func choose(increasedContrast: Bool, reduceTransparency: Bool) -> Self {
    increasedContrast || reduceTransparency ? .solid : .dimensional
  }
}
