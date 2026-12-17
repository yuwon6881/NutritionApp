package com.nutritionapp.mobile;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class NutritionPushNotificationsPluginTest {
    @Test public void onlyAFinishedEstimateIsSilentAndOnlyWhileTheAppIsOpen() {
        assertTrue(NutritionPushNotificationsPlugin.isShownByOpenApp("food-estimate", true));
        assertFalse(NutritionPushNotificationsPlugin.isShownByOpenApp("food-estimate", false));
        assertFalse(NutritionPushNotificationsPlugin.isShownByOpenApp("check-in", true));
        assertFalse(NutritionPushNotificationsPlugin.isShownByOpenApp(null, true));
    }
}
