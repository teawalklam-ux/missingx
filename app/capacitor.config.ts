import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.guiwei.housekeep',
  appName: '妈我东西呢',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_icon',
      iconColor: '#6366F1',
    },
    Camera: {
      permissions: {
        camera: 'CameraPermission',
        photos: 'PhotosPermission',
      },
    },
    CapacitorSQLite: {
      iosDatabaseLocation: 'Library/CapacitorDatabase',
      iosIsEncryption: false,
      iosKeychainPrefix: 'guiwei-housekeep',
      iosBiometric: {
        biometricAuth: false,
        biometricTitle: '解锁妈我东西呢数据库',
      },
      androidIsEncryption: false,
    },
  },
}

export default config
