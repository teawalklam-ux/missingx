# iOS 自签安装说明

妈我东西呢（MissingX）的 iOS 工程位于 `app/ios`。默认仍是离线优先：不配置 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` 时不会连接云端。

本仓库**不会**写入任何 Supabase 密钥。若要启用同步，请在构建前自行提供公开客户端配置，行为与 Android 相同。参见 [CLOUD_SYNC.md](./CLOUD_SYNC.md)。用户当前同步后端为 Supabase 项目 `housekeep`（`https://kwpbexvgcezgixbehzls.supabase.co`），anon / publishable key 必须在构建时注入，不能提交进 Git。

## 环境

- macOS + Xcode（需包含 iOS SDK 与 CocoaPods）
- Node.js 20+
- 真机运行：iOS 15.0 及以上。Xcode 27.2 要求最低部署目标为 iOS 15。当前工程用 iOS 27.2 SDK 编译；该 SDK 编译出的 App 仍可安装到 iOS 27.3 设备上。

## 构建未签名 IPA

```bash
cd app
npm ci
# 纯离线：保持 app/.env 为空或不创建
# 启用同步：复制 .env.example 为 .env，填入公开的 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY
npm run ipa
```

产物：

- `app/ios/App/output/MissingX-unsigned.ipa`
- 内含 `Payload/App.app`，`arm64`，`iphoneos` 真机包

等价手动步骤：

```bash
cd app
npm run sync:ios
bash scripts/build-ios-ipa.sh
```

模拟器调试：

```bash
cd app
npm run sync:ios
npx cap open ios
# 或
xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Debug \
  -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 18 Pro' \
  CODE_SIGNING_ALLOWED=NO build
```

## 自签并安装到自己的 iPhone

未签名 IPA **不能**直接点开安装。需要用你自己的 Apple ID 或开发者证书重新签名，再用侧载工具装到设备上。常见做法：

1. 在 Mac 上安装 [Sideloadly](https://sideloadly.io/) 或 [AltStore](https://altstore.io/)。
2. 用数据线连接 iPhone，在设备上信任这台电脑。
3. 打开 Sideloadly / AltStore，选择 `MissingX-unsigned.ipa`。
4. 使用你自己的 Apple ID 签名并安装。免费 Apple ID 的签名大约 7 天过期，到期后需要重新签装；付费开发者证书有效期更长。
5. 首次打开：设置 → 通用 → VPN 与设备管理，信任对应开发者。
6. 按系统提示允许通知、相机和相册。保存寻物清单到相册时会再次请求写入相册权限。

如果你有自己的 Apple Developer 证书和描述文件，也可以在 Xcode 中打开 `app/ios/App/App.xcworkspace`，设置 Signing Team 后直接安装到已连接的设备。

本机构建环境通常没有可用于用户 iPhone 的 Apple 签名身份，因此默认产出未签名 IPA。

## 功能说明

与 Android 对齐的能力包括：本地 SQLite、拍照/相册、本地通知、文件导出、系统分享、离线优先，以及在构建时提供公开客户端配置后的可选云同步。

iOS 差异：

- 没有 Android 的精确闹钟开关；通知按系统本地通知调度。
- 「保存 PNG」走系统文件导出；「保存到相册」写入系统相册。
- 浏览器预览仍使用内存数据库，刷新即清空。
