package com.guiwei.housekeep;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.annotation.RequiresApi;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

@CapacitorPlugin(
    name = "SavePng",
    permissions = @Permission(alias = "legacyStorage", strings = Manifest.permission.WRITE_EXTERNAL_STORAGE)
)
public class SavePngPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String filename = call.getString("filename");
        String data = call.getString("data");
        if (filename == null || !filename.matches("找不到的物品清单-[0-9]{13}\\.png") ||
            data == null || data.length() > 16000000 || !data.startsWith("iVBORw0KGgo")) {
            call.reject("无效的 PNG。");
            return;
        }
        if (call.getBoolean("gallery", false)) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                    getPermissionState("legacyStorage") != PermissionState.GRANTED) {
                requestPermissionForAlias("legacyStorage", call, "onStoragePermission");
            } else {
                saveToGallery(call);
            }
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/png");
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        try {
            startActivityForResult(call, intent, "writePng");
        } catch (Exception e) {
            call.reject("本机没有可用的保存位置。");
        }
    }

    @PermissionCallback
    private void onStoragePermission(PluginCall call) {
        if (getPermissionState("legacyStorage") != PermissionState.GRANTED) {
            call.reject("保存到相册需要存储权限，也可以选择「保存 PNG」。");
            return;
        }
        execute(() -> saveToGallery(call));
    }

    private void saveToGallery(PluginCall call) {
        try {
            byte[] png = Base64.decode(call.getString("data"), Base64.NO_WRAP);
            String filename = call.getString("filename");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                publishImage(filename, png);
            } else {
                saveLegacyImage(filename, png);
            }
            JSObject answer = new JSObject();
            answer.put("saved", true);
            call.resolve(answer);
        } catch (Exception e) {
            call.reject("保存到相册失败，请检查存储空间后重试。");
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private void publishImage(String filename, byte[] png) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, filename);
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/MissingX");
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
        Uri collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        Uri image = resolver.insert(collection, values);
        if (image == null) throw new IOException();
        try {
            try (OutputStream stream = resolver.openOutputStream(image, "w")) {
                if (stream == null) throw new IOException();
                stream.write(png);
            }
            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            if (resolver.update(image, values, null, null) != 1) throw new IOException();
        } catch (IOException | RuntimeException e) {
            resolver.delete(image, null, null);
            throw e;
        }
    }

    @SuppressWarnings("deprecation")
    private void saveLegacyImage(String filename, byte[] png) throws IOException {
        File pictures = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
        File album = new File(pictures, "MissingX");
        if (!album.isDirectory() && !album.mkdirs()) throw new IOException();
        File image = File.createTempFile(filename.substring(0, filename.length() - 4) + "-", ".png", album);
        try {
            try (OutputStream stream = new FileOutputStream(image)) {
                stream.write(png);
            }
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DATA, image.getAbsolutePath());
            values.put(MediaStore.Images.Media.DISPLAY_NAME, image.getName());
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            Uri uri = getContext().getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException();
        } catch (IOException | RuntimeException e) {
            image.delete();
            throw e;
        }
    }

    @ActivityCallback
    private void writePng(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject answer = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            answer.put("saved", false);
            call.resolve(answer);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null || !"content".equals(uri.getScheme())) {
            call.reject("无法打开所选位置。");
            return;
        }
        try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "w")) {
            if (stream == null) throw new java.io.IOException();
            stream.write(Base64.decode(call.getString("data"), Base64.NO_WRAP));
            answer.put("saved", true);
        } catch (Exception e) {
            call.reject("PNG 未能写入所选位置。");
            return;
        }
        call.resolve(answer);
    }
}
