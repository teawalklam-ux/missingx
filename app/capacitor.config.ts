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
  },
}

export default config
