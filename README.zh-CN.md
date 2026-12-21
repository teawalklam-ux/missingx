<p align="center">
  <img src="./assets/readme/zh-CN/hero.svg" width="100%" alt="妈我东西呢 MissingX — 离线优先的 Android 家庭物品收纳、临期提醒与寻物清单应用">
</p>

<p align="center">
  <strong>离线优先的家庭物品收纳、保质期预警与寻物助手——默认零云端开箱即用，也可按需接入自建同步。</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> | <strong>简体中文</strong>
</p>

<p align="center">
  <a href="#核心使用闭环">核心闭环</a> ·
  <a href="#本地优先与可选同步">离线与同步</a> ·
  <a href="#从源码构建">从源码构建</a> ·
  <a href="./docs/CLOUD_SYNC.md">自建云同步指南</a>
</p>

---

**妈我东西呢（MissingX）** 是一款基于本地 SQLite 的离线优先 Android / iOS 家庭收纳应用。支持多房产与房间空间管理、生产日期加保质期自动推算、食品/药品临期本地通知、无假位置的暂记待找与寻物清单 PNG 导出，以及可选的自建家庭多设备同步。

## 核心使用闭环

<p align="center">
  <img src="./assets/readme/zh-CN/workflow.svg" width="100%" alt="MissingX 四大日常收纳与寻物闭环：快速入库与保质期推算、食品药品临期提醒、暂记待找与寻物 PNG 卡片导出、修改迁移日志与 30 天回收站还原">
</p>

- **多空间与极速录入**：支持多房产和房间联动滚轮、新增自定义类型与常用单位、拍照或相册导入、多选批量迁移/改类型/删除并支持短暂撤销。
- **保质期推算与本地提醒**：输入生产日期与保质时长（日/月/年）自动计算到期日，或设为长期有效。食品提前 30 天预警，药品支持到期提醒及可选提前 7 天预警；允许通知后每日上午 09:00 汇总未来 60 天到期事项。
- **暂记待找与寻物卡片**：一时找不到物品时，可在录入页直接「暂记」名称与备注而不伪造位置，使用天/时/分三滚轮设置倒计时提醒；待办区支持一键生成「找不到的物品清单」PNG 图片保存或分享。
- **完整日志与 30 天恢复**：单件详情可查看逐项修改日志，清单页汇总全屋「物品迁移日志」；误删物品可在 30 天回收站连同原房间一并还原，支持一键导出在库 CSV。

## 本地优先与可选同步

<p align="center">
  <img src="./assets/readme/zh-CN/offline-sync.svg" width="100%" alt="本地优先存储与可选自建云同步架构图：默认 100% 纯本机 SQLite 离线运行，仅在配置环境变量时按需启用自建家庭同步">
</p>

- **默认模式（零云端）**：保持 `app/.env` 留空（或不创建）。全部物品、照片、暂记待找、提醒与日志均仅存于手机本地，不发起任何外部网络请求。
- **可选自建同步**：需要跨设备或家庭多人共管时，可使用仓库自带的 SQL 脚本（`cloud-setup.sql` 与 `supabase/migrations/`）部署到自己的 Supabase 实例，并在构建前填入公开客户端配置 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`。详细步骤见 [docs/CLOUD_SYNC.md](./docs/CLOUD_SYNC.md)。

## 从源码构建

### 环境要求

- Node.js 20+、JDK 17、Android SDK 34
- iOS 构建另需 macOS、带 iOS SDK 的 Xcode，以及 CocoaPods

### 浏览器开发预览（内存模式）

```bash
cd app
npm ci
npm run dev
```

> 浏览器预览仅使用内存数据，刷新即清空；正式数据持久化运行于 Android 与 iOS 端。

### 构建 Android APK

1. 复制 `app/.env.example` 为 `app/.env`（纯离线模式保持两项为空即可；启用自建同步时再填入公开客户端地址与密钥）。
2. *（可选）* 如需使用自定义包名，请修改 `app/capacitor.config.ts` 中的 `appId` 与 `app/android/app/build.gradle` 中的 `applicationId`。
3. 同步前端产物并构建 Android 包：

```bash
cd app
npm ci
npm run sync
cd android
./gradlew assembleDebug
```

如需构建正式签名包（`assembleRelease`），请在 `app/android/keystore.properties`（已被 `.gitignore` 排除）填写 `storeFile`、`storePassword`、`keyAlias` 与 `keyPassword`。请单独妥善保管正式签名密钥，后续覆盖升级需使用同一签名。

### 构建未签名 iOS IPA

```bash
cd app
npm ci
npm run ipa
```

产物为 `app/ios/App/output/MissingX-unsigned.ipa`（`Payload/App.app`，arm64，iphoneos）。请用自己的 Apple ID 或证书，通过 Sideloadly、AltStore 或 Xcode 签名后再安装到设备。详见 [docs/IOS.md](./docs/IOS.md)。

## 许可证

本项目基于 [MIT 许可证](./LICENSE) 开源。第三方运行期组件许可文本保留在 [`app/licenses/`](./app/licenses/) 目录中。
