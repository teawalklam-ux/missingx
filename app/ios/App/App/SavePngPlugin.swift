import Foundation
import Capacitor
import Photos
import UIKit

@objc(SavePngPlugin)
public class SavePngPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SavePngPlugin"
    public let jsName = "SavePng"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise)
    ]

    @objc func save(_ call: CAPPluginCall) {
        guard let filename = call.getString("filename"),
              filename.range(of: #"^找不到的物品清单-[0-9]{13}\.png$"#, options: .regularExpression) != nil,
              let data = call.getString("data"),
              data.count <= 16_000_000,
              data.hasPrefix("iVBORw0KGgo"),
              let png = Data(base64Encoded: data) else {
            call.reject("无效的 PNG。")
            return
        }

        if call.getBool("gallery") ?? false {
            saveToGallery(call, png: png)
            return
        }
        exportFile(call, png: png, filename: filename)
    }

    private func saveToGallery(_ call: CAPPluginCall, png: Data) {
        let finish: (PHAuthorizationStatus) -> Void = { status in
            guard status == .authorized || status == .limited else {
                call.reject("保存到相册需要相册权限，也可以选择「保存 PNG」。")
                return
            }
            PHPhotoLibrary.shared().performChanges({
                let request = PHAssetCreationRequest.forAsset()
                request.addResource(with: .photo, data: png, options: nil)
            }, completionHandler: { success, _ in
                if success {
                    call.resolve(["saved": true])
                } else {
                    call.reject("保存到相册失败，请检查存储空间后重试。")
                }
            })
        }

        PHPhotoLibrary.requestAuthorization(for: .addOnly, handler: finish)
    }

    private func exportFile(_ call: CAPPluginCall, png: Data, filename: String) {
        DispatchQueue.main.async {
            do {
                let url = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
                try png.write(to: url, options: .atomic)
                let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
                let delegate = DocumentExportDelegate(call: call)
                picker.delegate = delegate
                objc_setAssociatedObject(picker, &DocumentExportDelegate.associationKey, delegate, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
                guard let presenter = self.bridge?.viewController else {
                    call.reject("本机没有可用的保存位置。")
                    return
                }
                if let popover = picker.popoverPresentationController {
                    popover.sourceView = presenter.view
                    popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
                    popover.permittedArrowDirections = []
                }
                presenter.present(picker, animated: true)
            } catch {
                call.reject("PNG 未能写入所选位置。")
            }
        }
    }
}

private class DocumentExportDelegate: NSObject, UIDocumentPickerDelegate {
    static var associationKey: UInt8 = 0
    private let call: CAPPluginCall

    init(call: CAPPluginCall) {
        self.call = call
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        call.resolve(["saved": false])
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        call.resolve(["saved": !urls.isEmpty])
    }
}
