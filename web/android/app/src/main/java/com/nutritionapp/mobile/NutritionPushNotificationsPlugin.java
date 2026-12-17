package com.nutritionapp.mobile;

import android.Manifest;

import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.google.firebase.messaging.RemoteMessage;

/** Keep the existing push plugin, without alerting for a result the open app is already showing. */
@CapacitorPlugin(name = "PushNotifications", permissions = {
        @Permission(strings = {Manifest.permission.POST_NOTIFICATIONS}, alias = "receive")
})
public class NutritionPushNotificationsPlugin extends PushNotificationsPlugin {
    private static final String FOOD_ESTIMATE = "food-estimate";

    @Override public void fireNotification(RemoteMessage message) {
        if (isShownByOpenApp(message.getData().get("kind"), MainActivity.isForeground())) return;
        super.fireNotification(message);
    }

    static boolean isShownByOpenApp(String kind, boolean foreground) {
        return foreground && FOOD_ESTIMATE.equals(kind);
    }
}
