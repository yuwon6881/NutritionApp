package com.nutritionapp.mobile;

import android.content.Intent;
import android.webkit.CookieManager;
import androidx.work.WorkManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import org.json.JSONArray;
import org.json.JSONObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NutritionDevice")
public class NutritionDevicePlugin extends Plugin {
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
