package com.nutritionapp.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.webkit.CookieManager;
import androidx.activity.result.ActivityResult;
import androidx.work.WorkManager;
import com.getcapacitor.Bridge;
import com.getcapacitor.Plugin;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import org.json.JSONArray;
import org.json.JSONObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NutritionDevice")
public class NutritionDevicePlugin extends Plugin {
    private static final ExecutorService EXPORT_IO = Executors.newSingleThreadExecutor();
    private String pendingExportName;
    private boolean savingExport;

    void incomingPhotoReady() { notifyListeners("incomingPhotoReady", new JSObject(), true); }

    @PluginMethod public void getIncomingImage(PluginCall call) {
        try {
            JSObject result = new JSObject();
            JSObject pending = IncomingImageStore.get(getContext()).peek();
            result.put("image", pending == null ? JSONObject.NULL : pending);
            call.resolve(result);
        } catch (Exception failure) { call.reject("The shared image could not be checked.", "share_read_failed"); }
    }

    @PluginMethod public void readIncomingImage(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("base64", IncomingImageStore.get(getContext()).read(call.getString("id")));
            call.resolve(result);
        } catch (Exception failure) { call.reject("The shared image could not be read.", "share_read_failed"); }
    }

    @PluginMethod public void discardIncomingImage(PluginCall call) {
        try { IncomingImageStore.get(getContext()).discard(call.getString("id")); call.resolve(); }
        catch (Exception failure) { call.reject("The shared image could not be cleared.", "share_delete_failed"); }
    }
    private ExportFileStore exports() { return new ExportFileStore(getContext().getCacheDir()); }

    @PluginMethod public void beginExportFile(PluginCall call) {
        try { exports().begin(call.getString("name")); call.resolve(); }
        catch (Exception failure) { call.reject("The export file could not be started.", "export_write_failed"); }
    }

    @PluginMethod public void appendExportFile(PluginCall call) {
        try { exports().append(call.getString("name"), call.getString("base64")); call.resolve(); }
        catch (Exception failure) { call.reject("The export file could not be written.", "export_write_failed"); }
    }

    @PluginMethod public void finishExportFile(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("uri", android.net.Uri.fromFile(exports().finish(call.getString("name"))).toString());
            call.resolve(result);
        } catch (Exception failure) { call.reject("The export file could not be finished.", "export_write_failed"); }
    }

    @PluginMethod public void saveExportFile(PluginCall call) {
        if (savingExport) {
            call.reject("An export save dialog is already open.", "export_save_in_progress");
            return;
        }
        String name = call.getString("name");
        String mimeType = call.getString("mimeType");
        try {
            exports().finish(name);
        } catch (Exception failure) {
            call.reject("The export file could not be finished.", "export_write_failed");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType != null && !mimeType.isBlank() ? mimeType : "application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        pendingExportName = name;
        savingExport = true;
        try {
            startActivityForResult(call, intent, "saveExportFileResult");
        } catch (ActivityNotFoundException unavailable) {
            savingExport = false;
            pendingExportName = null;
            call.reject("No file saver is available on this device.", "export_picker_unavailable");
        }
    }

    @ActivityCallback
    private void saveExportFileResult(PluginCall call, ActivityResult result) {
        String name = pendingExportName;
        pendingExportName = null;
        savingExport = false;
        Bridge activeBridge = getBridge();
        if (call == null) {
            exports().discard();
            return;
        }
        Uri destination = result.getResultCode() == Activity.RESULT_OK && result.getData() != null
                ? result.getData().getData()
                : null;
        if (destination == null) {
            exports().discard();
            if (activeBridge != null) {
                activeBridge.execute(() -> {
                    JSObject outcome = new JSObject();
                    outcome.put("outcome", "cancelled");
                    call.resolve(outcome);
                });
            }
            return;
        }
        Context context = getContext().getApplicationContext();
        EXPORT_IO.execute(() -> {
            ExportFileStore store = new ExportFileStore(context.getCacheDir());
            try {
                File source = store.resolvePending(name);
                try (OutputStream out = context.getContentResolver().openOutputStream(destination)) {
                    if (out == null) throw new IOException("Export destination could not be opened.");
                    ExportFileStore.copy(source, out);
                }
                store.discard();
                if (activeBridge != null) {
                    activeBridge.execute(() -> {
                        JSObject outcome = new JSObject();
                        outcome.put("outcome", "saved");
                        call.resolve(outcome);
                    });
                }
            } catch (Exception failure) {
                store.discard();
                if (activeBridge != null) {
                    activeBridge.execute(() -> call.reject("The export file could not be saved.", "export_save_failed"));
                }
            }
        });
    }

    @PluginMethod public void discardExportFile(PluginCall call) { exports().discard(); call.resolve(); }

    void shortcutReady() { notifyListeners("shortcutReady", new JSObject(), true); }

    @PluginMethod public void getPendingShortcut(PluginCall call) {
        JSObject result = new JSObject();
        JSObject shortcut = NativeShortcutStore.read(getContext());
        result.put("shortcut", shortcut == null ? JSONObject.NULL : shortcut);
        call.resolve(result);
    }

    @PluginMethod public void acknowledgeShortcut(PluginCall call) {
        try { NativeShortcutStore.acknowledge(getContext(), call.getString("id")); call.resolve(); }
        catch (RuntimeException failure) { call.reject("The shortcut is still pending.", "shortcut_save_failed"); }
    }
    @PluginMethod public void getReminderCapabilities(PluginCall call) {
        try { call.resolve(ReminderCapabilities.read(getContext())); }
        catch (RuntimeException failure) { call.reject("Reminder readiness could not be checked.", "capabilities_unavailable"); }
    }

    @PluginMethod public void openReminderSettings(PluginCall call) {
        Intent intent = ReminderCapabilities.settings(getContext(), Boolean.TRUE.equals(call.getBoolean("channel", false)));
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (RuntimeException failure) { call.reject("These settings are not available on this phone.", "settings_unavailable"); }
    }

    @PluginMethod public void syncPendingMutations(PluginCall call) {
        String accountId = call.getString("accountId");
        String origin = call.getString("origin");
        JSArray queue = call.getArray("queue");
        boolean immediate = Boolean.TRUE.equals(call.getBoolean("immediate", false));
        try {
            PendingOutboxStore store = PendingOutboxStore.get(getContext());
            store.syncQueue(accountId, origin, queue == null ? new JSONArray() : queue);
            WorkManager work = WorkManager.getInstance(getContext());
            if (!store.hasPendingWork()) {
                work.cancelUniqueWork(PendingOutboxWorker.UNIQUE_WORK_NAME);
                call.resolve();
                return;
            }
            try {
                CookieManager cookies = CookieManager.getInstance();
                if (cookies != null) cookies.flush();
            } catch (Throwable ignored) { /* Best-effort cookie flush before potential process exit. */ }
            long delayMs = immediate ? 0L : store.earliestDelayMs(System.currentTimeMillis());
            PendingOutboxWorker.schedule(getContext(), delayMs, immediate);
            call.resolve();
        } catch (Exception failure) { call.reject("Could not schedule background sync.", "outbox_sync_failed"); }
    }

    @PluginMethod public void readSyncedMutations(PluginCall call) {
        String accountId = call.getString("accountId");
        try {
            JSObject result = new JSObject();
            JSONArray outcomes = accountId == null ? new JSONArray() : PendingOutboxStore.get(getContext()).readApplied(accountId);
            result.put("outcomes", outcomes);
            call.resolve(result);
        } catch (Exception failure) { call.reject("Could not read background sync outcomes.", "outbox_read_failed"); }
    }

    @PluginMethod public void retireSyncedMutations(PluginCall call) {
        String accountId = call.getString("accountId");
        JSArray ids = call.getArray("ids");
        try {
            if (accountId != null && ids != null) PendingOutboxStore.get(getContext()).retireApplied(accountId, ids);
            call.resolve();
        } catch (Exception failure) { call.reject("Could not clear saved background sync outcomes.", "outbox_retire_failed"); }
    }

    @PluginMethod public void clearPendingMutations(PluginCall call) {
        String accountId = call.getString("accountId");
        try {
            PendingOutboxStore store = PendingOutboxStore.get(getContext());
            store.clearAccount(accountId);
            if (!store.hasPendingWork()) {
                WorkManager.getInstance(getContext()).cancelUniqueWork(PendingOutboxWorker.UNIQUE_WORK_NAME);
            }
            call.resolve();
        } catch (Exception failure) { call.reject("Could not clear background sync state.", "outbox_clear_failed"); }
    }

    @PluginMethod public void updateWidgetSummary(PluginCall call) {
        try {
            boolean saved = NutritionWidgetStore.save(
                getContext(),
                call.getString("accountId"),
                call.getString("date"),
                call.getString("caloriesText"),
                call.getString("caloriesSubtext", ""),
                call.getString("macrosText", ""),
                call.getString("timeZone", "")
            );
            if (!saved) {
                call.reject("Widget summary payload is invalid.", "widget_invalid");
                return;
            }
            NutritionWidgetProvider.refreshAll(getContext());
            call.resolve();
        } catch (RuntimeException failure) {
            call.reject("Could not update home-screen widget.", "widget_update_failed");
        }
    }

    @PluginMethod public void clearWidgetSummary(PluginCall call) {
        try {
            NutritionWidgetStore.clear(getContext());
            NutritionWidgetProvider.refreshAll(getContext());
            call.resolve();
        } catch (RuntimeException failure) {
            call.reject("Could not clear home-screen widget.", "widget_clear_failed");
        }
    }
}
