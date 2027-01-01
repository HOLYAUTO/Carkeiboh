Pod::Spec.new do |s|
  s.name           = 'IjilogWatch'
  s.version        = '1.0.0'
  s.summary        = 'Apple Watch のイジログとのやりとり（WatchConnectivity）'
  s.description    = 'Apple Watch で入れた記録を受け取り、クルマの一覧を Apple Watch に渡す'
  s.license        = 'UNLICENSED'
  s.author         = '株式会社HOLY'
  s.homepage       = 'https://github.com/holy-auto/Carkeiboh'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WatchConnectivity'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
