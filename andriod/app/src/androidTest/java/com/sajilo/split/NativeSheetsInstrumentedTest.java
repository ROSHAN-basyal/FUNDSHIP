package com.sajilo.split;

import static androidx.test.espresso.Espresso.closeSoftKeyboard;
import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.Espresso.pressBack;
import static androidx.test.espresso.action.ViewActions.click;
import static androidx.test.espresso.action.ViewActions.replaceText;
import static androidx.test.espresso.assertion.ViewAssertions.doesNotExist;
import static androidx.test.espresso.assertion.ViewAssertions.matches;
import static androidx.test.espresso.matcher.ViewMatchers.isClickable;
import static androidx.test.espresso.matcher.ViewMatchers.isDisplayed;
import static androidx.test.espresso.matcher.ViewMatchers.withContentDescription;
import static androidx.test.espresso.matcher.ViewMatchers.withText;

import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.startsWith;

import android.app.Instrumentation;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Assume;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.HashMap;
import java.util.Map;

/** Home, the Lend sheet and a person's history on a real device, from made-up data and without a server. */
@RunWith(AndroidJUnit4.class)
public class NativeSheetsInstrumentedTest {
    private static final String[] STORES = { "fundship_secure_session", "fundship_last_verified_snapshot" };
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private final Map<String, Map<String, ?>> before = new HashMap<>();
    private MainActivity activity;

    @Before public void openWithMadeUpData() throws JSONException {
        Context context = instrumentation.getTargetContext();
        KeyguardManager keyguard = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        Assume.assumeFalse("This needs an unlocked device", keyguard != null && keyguard.isDeviceLocked());
        // Whoever is signed in on this device is put back afterwards.
        for (String store : STORES) {
            SharedPreferences preferences = context.getSharedPreferences(store, Context.MODE_PRIVATE);
            before.put(store, new HashMap<>(preferences.getAll()));
            preferences.edit().clear().commit();
        }
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        activity = (MainActivity) instrumentation.startActivitySync(intent);
        JSONObject data = snapshot();
        instrumentation.runOnMainSync(() -> activity.accept(data));
    }

    @After public void putTheSessionBack() {
        if (activity != null) instrumentation.runOnMainSync(activity::finish);
        for (Map.Entry<String, Map<String, ?>> store : before.entrySet()) {
            SharedPreferences.Editor editor = instrumentation.getTargetContext().getSharedPreferences(store.getKey(), Context.MODE_PRIVATE).edit().clear();
            for (Map.Entry<String, ?> entry : store.getValue().entrySet()) {
                if (entry.getValue() instanceof Long) editor.putLong(entry.getKey(), (Long) entry.getValue());
                else if (entry.getValue() instanceof Integer) editor.putInt(entry.getKey(), (Integer) entry.getValue());
                else editor.putString(entry.getKey(), String.valueOf(entry.getValue()));
            }
            editor.commit();
        }
    }

    @Test public void lendKeepsWhatYouTypedAndBackClosesIt() {
        onView(withText("You’re owed")).check(matches(isDisplayed()));
        onView(allOf(withText("Lend"), isClickable())).perform(click());
        onView(withContentDescription("Amount in rupees")).perform(replaceText("1500"));
        onView(withContentDescription("Amount in rupees")).check(matches(withText("1,500")));
        closeSoftKeyboard();
        onView(withContentDescription("Close")).perform(click());
        onView(withContentDescription("Amount in rupees")).check(doesNotExist());
        onView(allOf(withText("Lend"), isClickable())).perform(click());
        onView(withContentDescription("Amount in rupees")).check(matches(withText("1,500")));
        closeSoftKeyboard();
        pressBack();
        onView(withText("You’re owed")).check(matches(isDisplayed()));
    }

    @Test public void aPersonOpensAndBackReturnsHome() {
        onView(withText("Nawaraj Poudel")).perform(click());
        onView(withText("Momo")).check(matches(isDisplayed()));
        onView(withText(startsWith("you lent"))).check(matches(isDisplayed()));
        pressBack();
        onView(withText("People")).check(matches(isDisplayed()));
    }

    private static JSONObject snapshot() throws JSONException {
        JSONObject me = new JSONObject().put("id", "me").put("credentialId", "ME-001").put("name", "Roshan Basyal").put("hasMpin", true);
        JSONObject friend = new JSONObject().put("id", "friend").put("credentialId", "NP-002").put("name", "Nawaraj Poudel").put("avatarColor", "#687FBC");
        JSONObject lend = new JSONObject().put("id", "p1").put("initiatorId", "me").put("payerId", "friend").put("payerName", "Nawaraj Poudel")
            .put("payeeId", "me").put("payeeName", "Roshan Basyal").put("amount", 450).put("purpose", "Momo").put("status", "verified")
            .put("createdAt", "2026-07-22T12:00:00.000Z");
        return new JSONObject().put("revision", 1).put("user", me)
            .put("payments", new JSONObject().put("incoming", new JSONArray()).put("outgoing", new JSONArray()))
            .put("transactions", new JSONArray().put(lend))
            .put("ledger", new JSONArray().put(new JSONObject().put("personId", "friend").put("name", "Nawaraj Poudel").put("amount", 450)))
            .put("totals", new JSONObject().put("owedToYou", 450).put("youOwe", 0))
            .put("connections", new JSONArray().put(friend)).put("connectionRequests", new JSONArray());
    }
}
