package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.drawable.ColorDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * Owns the session, the data and the way around the app: Home, with a person or
 * your own page on top of it, and sheets above those.
 */
public class MainActivity extends AppCompatActivity {
    /** Set by a notification: the request to show. */
    static final String EXTRA_REQUEST = "request";

    private static final long SYNC_MS = 6000;
    private static final long UNLOCKED_MS = 5 * 60 * 1000L;
    private static final int PHOTO_SIZE = 192;
    private static WeakReference<MainActivity> visible = new WeakReference<>(null);

    private final FundsApi api = new FundsApi();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService photos = Executors.newSingleThreadExecutor();
    private SecureSessionStore sessions;
    private SnapshotStore snapshots;
    private OfflinePaymentQueue queue;
    private AppUpdateManager updates;
    private ConnectivityManager connectivity;
    private ConnectivityManager.NetworkCallback connectivityCallback;
    private boolean online;
    private boolean foreground;
    private boolean syncing;
    private boolean pushRegistered;
    private boolean askedForNotifications;

    private JSONObject data;
    /** Kept in memory for the forced password change that follows a first sign-in. */
    private String typedPassword = "";
    private long unlockedUntil;
    private String wantedRequest = "";
    private String restorePage = "";

    private FrameLayout root;
    private int safeTop;
    private FrameLayout pages;
    private HomePage home;
    private Page top;
    private Sheets.SentSheet sentSheet;
    private TextView note;

    private final ActivityResultLauncher<PickVisualMediaRequest> photoPicker =
        registerForActivityResult(new ActivityResultContracts.PickVisualMedia(), this::usePhoto);
    private final ActivityResultLauncher<String> notificationPermission =
        registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> dataChanged());

    private final Runnable heartbeat = new Runnable() {
        @Override public void run() {
            announceSent();
            sync();
            if (foreground) handler.postDelayed(this, SYNC_MS);
        }
    };

    private final OnBackPressedCallback closePage = new OnBackPressedCallback(false) {
        @Override public void handleOnBackStarted(@NonNull BackEventCompat event) {
            if (home != null) home.view.setVisibility(View.VISIBLE);
        }

        @Override public void handleOnBackProgressed(@NonNull BackEventCompat event) {
            if (top == null) return;
            top.view.setTranslationX(event.getProgress() * NativeUi.dp(MainActivity.this, 56));
            top.view.setAlpha(1 - event.getProgress() * .35f);
        }

        @Override public void handleOnBackCancelled() {
            if (top != null) top.view.animate().translationX(0).alpha(1).setDuration(200).setInterpolator(NativeUi.SPRING).withEndAction(MainActivity.this::settlePages).start();
        }

        @Override public void handleOnBackPressed() { back(); }
    };

    // Lifecycle

    @Override protected void onCreate(Bundle saved) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(saved);
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE | WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        window.setBackgroundDrawable(new ColorDrawable(NativeUi.BACKGROUND));
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(true);
        bars.setAppearanceLightNavigationBars(true);

        root = new FrameLayout(this);
        root.setBackgroundColor(NativeUi.BACKGROUND);
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets system = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets keyboard = insets.getInsets(WindowInsetsCompat.Type.ime());
            safeTop = system.top;
            view.setPadding(system.left, view.getPaddingTop(), system.right, Math.max(system.bottom, keyboard.bottom));
            fitTop();
            return WindowInsetsCompat.CONSUMED;
        });
        getOnBackPressedDispatcher().addCallback(this, closePage);

        sessions = new SecureSessionStore(this);
        api.onSession(sessions::extend);
        snapshots = new SnapshotStore(this);
        queue = new OfflinePaymentQueue(this);
        online = NetworkState.isOnline(this);
        watchConnection();
        PaymentNotificationManager.createChannel(this);
        if (saved == null) readIntent(getIntent());
        else restorePage = saved.getString("page", "");
        updates = new AppUpdateManager(this, api);
        open();
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        visible = new WeakReference<>(this);
        online = NetworkState.isOnline(this);
        OfflinePaymentQueue.setListener(() -> {
            announceSent();
            dataChanged();
            sync();
        });
        updates.onResume();
        dataChanged();
        handler.removeCallbacks(heartbeat);
        handler.post(heartbeat);
    }

    @Override protected void onPause() {
        foreground = false;
        visible.clear();
        OfflinePaymentQueue.setListener(null);
        updates.onPause();
        handler.removeCallbacks(heartbeat);
        super.onPause();
    }

    @Override protected void onStop() {
        lock();
        super.onStop();
    }

    @Override protected void onDestroy() {
        FundshipSheet.dismissAll(this);
        updates.destroy();
        api.shutdown();
        photos.shutdownNow();
        handler.removeCallbacksAndMessages(null);
        if (connectivity != null && connectivityCallback != null) {
            try { connectivity.unregisterNetworkCallback(connectivityCallback); }
            catch (RuntimeException ignored) { /* It was never registered. */ }
        }
        super.onDestroy();
    }

    @Override protected void onSaveInstanceState(@NonNull Bundle state) {
        super.onSaveInstanceState(state);
        if (top instanceof PersonPage) state.putString("page", ((PersonPage) top).personId);
        else if (top instanceof YouPage) state.putString("page", "you");
        else if (top instanceof RequestsPage) state.putString("page", "requests");
    }

    @Override protected void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readIntent(intent);
        showWantedRequest(false);
        sync();
    }

    /** A push arrived. True when the open app takes care of it, so no notification is needed. */
    static boolean refreshIfVisible() {
        MainActivity activity = visible.get();
        if (activity == null) return false;
        activity.handler.post(activity::sync);
        return true;
    }

    // What the screens use

    FundsApi api() { return api; }
    JSONObject data() { return data; }
    OfflinePaymentQueue queue() { return queue; }
    boolean isOnline() { return online; }

    /** Changes something on the server and takes over the data it answers with. */
    void run(String method, String path, JSONObject body, String done, Consumer<Boolean> finished) {
        if (!online) {
            problem("You’re offline. Try again once you’re connected.");
            finished.accept(false);
            return;
        }
        api.send(method, path, body, new FundsApi.Callback() {
            @Override public void success(JSONObject snapshot) {
                if (isDestroyed()) return;
                accept(snapshot);
                note(done);
                finished.accept(true);
            }

            @Override public void error(String message) {}

            @Override public void error(String message, int status, boolean networkFailure) {
                if (isDestroyed()) return;
                if (status == 401) {
                    sessionEnded();
                    return;
                }
                problem(message);
                finished.accept(false);
            }
        });
    }

    /** Runs the action after a fingerprint or MPIN. One check is enough for five minutes in the open app. */
    void unlock(String title, String subtitle, Runnable action) {
        if (SystemClock.elapsedRealtime() < unlockedUntil || !online) {
            action.run();
            return;
        }
        Runnable unlocked = () -> {
            unlockedUntil = SystemClock.elapsedRealtime() + UNLOCKED_MS;
            action.run();
        };
        int strength = BiometricManager.Authenticators.BIOMETRIC_WEAK;
        if (BiometricManager.from(this).canAuthenticate(strength) != BiometricManager.BIOMETRIC_SUCCESS) {
            Sheets.askMpin(this, unlocked);
            return;
        }
        BiometricPrompt prompt = new BiometricPrompt(this, ContextCompat.getMainExecutor(this), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) { unlocked.run(); }
            @Override public void onAuthenticationError(int code, @NonNull CharSequence message) {
                // Backing out means no. Anything else still leaves the MPIN.
                if (code != BiometricPrompt.ERROR_USER_CANCELED && code != BiometricPrompt.ERROR_CANCELED) Sheets.askMpin(MainActivity.this, unlocked);
            }
        });
        prompt.authenticate(new BiometricPrompt.PromptInfo.Builder()
            .setTitle(title)
            .setSubtitle(subtitle)
            .setAllowedAuthenticators(strength)
            .setNegativeButtonText("Use MPIN")
            .setConfirmationRequired(false)
            .build());
    }

    void lock() { unlockedUntil = 0; }

    void openPerson(String id) { openPage(new PersonPage(this, id)); }
    void openYou() { openPage(new YouPage(this)); }
    void openRequests() { openPage(new RequestsPage(this)); }

    void openSent(String key) {
        if (FundshipSheet.isShowing()) return;
        for (Ledger.Sent entry : Ledger.waiting(data)) {
            if (entry.key.equals(key)) sentSheet = new Sheets.SentSheet(this, entry, () -> sentSheet = null);
        }
    }

    void choosePhoto() {
        photoPicker.launch(new PickVisualMediaRequest.Builder().setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE).build());
    }

    void openNotificationSettings() {
        if (Build.VERSION.SDK_INT >= 33 && !PaymentNotificationManager.allowed(this) && shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS);
            return;
        }
        startActivity(PaymentNotificationManager.settingsIntent(this));
    }

    // Session

    void signIn(String credentialId, String password, Consumer<String> failed) {
        if (!online) {
            failed.accept("You’re offline. Connect to sign in.");
            return;
        }
        api.login(credentialId, password, new Sheets.Reply(this, failed) {
            @Override public void success(JSONObject response) {
                String token = response.optString("token");
                String id = text(response.optJSONObject("user"), "credentialId");
                api.setToken(token);
                try { sessions.save(token, id.isEmpty() ? credentialId : id); }
                catch (Exception ignored) { toast("Signed in, but this phone can’t remember it."); }
                typedPassword = password;
                load(failed);
            }
        });
    }

    /** Fetches everything and moves on to whichever screen the account is ready for. */
    void load(Consumer<String> failed) {
        api.bootstrap(new FundsApi.Callback() {
            @Override public void success(JSONObject snapshot) { if (!isDestroyed()) accept(snapshot); }
            @Override public void error(String message) {}
            @Override public void error(String message, int status, boolean networkFailure) {
                if (isDestroyed()) return;
                if (status == 401) sessionEnded();
                else failed.accept(message);
            }
        });
    }

    /** Starts from what this phone remembers. */
    void open() {
        if (!sessions.exists()) {
            showSignIn("");
            return;
        }
        try { api.setToken(sessions.load()); }
        catch (Exception unreadable) {
            clearSession();
            showSignIn("Please sign in again.");
            return;
        }
        OfflinePaymentQueue.schedule(this, 0);
        JSONObject cached = snapshots.load();
        if (cached != null && sessions.credentialId().equalsIgnoreCase(text(cached.optJSONObject("user"), "credentialId"))) {
            accept(cached);
            return;
        }
        show(EntryScreens.loading(this));
        load(message -> show(EntryScreens.failed(this, message)));
    }

    void signOut() {
        // The phone signs out either way; telling the server is a courtesy.
        api.post("/auth/logout", new JSONObject(), new FundsApi.Callback() {
            @Override public void success(JSONObject ignored) {}
            @Override public void error(String ignored) {}
        });
        clearSession();
        showSignIn("");
    }

    void sessionEnded() {
        clearSession();
        showSignIn("You’ve been signed out. Sign in again.");
    }

    private void clearSession() {
        PushTokenRegistration.cancelPending(this);
        PaymentNotificationManager.clear(this);
        FundshipSheet.dismissAll(this);
        LendSheet.forget();
        lock();
        pushRegistered = false;
        typedPassword = "";
        wantedRequest = "";
        api.clearToken();
        sessions.clear();
        snapshots.clear();
        data = null;
    }

    private void showSignIn(String message) { show(EntryScreens.signIn(this, sessions.credentialId(), message)); }

    // Data

    /** Takes over a snapshot from the server, unless a slower answer arrives after a newer one. */
    void accept(JSONObject snapshot) {
        JSONObject user = snapshot == null ? null : snapshot.optJSONObject("user");
        if (user == null) return;
        boolean samePerson = data != null && Ledger.userId(data).equals(text(user, "id"));
        if (samePerson && snapshot.optLong("revision") < data.optLong("revision")) return;
        data = snapshot;
        snapshots.save(snapshot);
        String step = text(user, "onboardingStep");
        if (step.equals("change_password") || user.optBoolean("mustChangePassword")) {
            show(EntryScreens.firstPassword(this, typedPassword));
            return;
        }
        if (step.equals("create_mpin") || !user.optBoolean("hasMpin")) {
            show(EntryScreens.firstMpin(this));
            return;
        }
        typedPassword = "";
        if (!pushRegistered) {
            pushRegistered = true;
            PushTokenRegistration.refresh(this);
        }
        PaymentNotificationManager.reconcile(this, Ledger.incoming(snapshot));
        if (home == null) buildShell();
        else dataChanged();
        showWantedRequest(false);
    }

    /** Lets every open screen catch up with the data, the queue and the connection. */
    void dataChanged() {
        if (home == null) return;
        home.render();
        if (top != null) top.render();
        if (sentSheet != null) sentSheet.render();
    }

    private void sync() {
        // Before Home exists you are typing a first password or MPIN; leave that screen alone.
        if (syncing || !online || api.token().isEmpty() || home == null) return;
        syncing = true;
        String token = api.token();
        api.sync(data.optLong("revision"), new FundsApi.Callback() {
            @Override public void success(JSONObject response) {
                syncing = false;
                if (isDestroyed() || !token.equals(api.token())) return;
                if (response.optBoolean("changed")) accept(response.optJSONObject("snapshot"));
                else if (home != null) NativeUi.refreshTimes(pages);
                showWantedRequest(true);
            }

            @Override public void error(String message) {}

            @Override public void error(String message, int status, boolean networkFailure) {
                syncing = false;
                if (!isDestroyed() && status == 401 && token.equals(api.token())) sessionEnded();
            }
        });
    }

    private void announceSent() {
        int sent = queue.consumeSyncedCount();
        if (sent > 0) note(sent == 1 ? "Back online. Your saved lend was sent." : "Back online. " + sent + " saved lends were sent.");
    }

    private void watchConnection() {
        connectivity = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivity == null) return;
        connectivityCallback = new ConnectivityManager.NetworkCallback() {
            @Override public void onCapabilitiesChanged(@NonNull Network network, @NonNull NetworkCapabilities capabilities) { check(); }
            @Override public void onLost(@NonNull Network network) { check(); }
            private void check() {
                handler.post(() -> {
                    boolean now = NetworkState.isOnline(MainActivity.this);
                    if (now == online) return;
                    online = now;
                    dataChanged();
                    if (!now) return;
                    if (sessions.exists()) OfflinePaymentQueue.schedule(MainActivity.this, 0);
                    sync();
                });
            }
        };
        try { connectivity.registerDefaultNetworkCallback(connectivityCallback); }
        catch (RuntimeException ignored) { connectivityCallback = null; }
    }

    // A request opened from a notification

    private void readIntent(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String request = intent.getStringExtra(EXTRA_REQUEST);
        if (request != null) wantedRequest = request;
    }

    /** @param upToDate whether the data just came from the server, so a missing request really is gone */
    private void showWantedRequest(boolean upToDate) {
        if (wantedRequest.isEmpty() || home == null) return;
        for (JSONObject lend : Ledger.incoming(data)) {
            if (!text(lend, "id").equals(wantedRequest)) continue;
            FundshipSheet.dismissAll(this);
            closeTop(false);
            home.focus(wantedRequest);
            wantedRequest = "";
            return;
        }
        if (!upToDate) return;
        wantedRequest = "";
        note("You already answered that one.");
    }

    // Screens

    private void show(View screen) {
        home = null;
        top = null;
        note = null;
        closePage.setEnabled(false);
        root.removeAllViews();
        root.addView(screen, new FrameLayout.LayoutParams(-1, -1));
        fitTop();
        screen.setAlpha(0);
        screen.animate().alpha(1).setDuration(260).start();
    }

    int safeTop() { return safeTop; }

    /** Pages reach up behind the status bar on their own; every other screen starts below it. */
    private void fitTop() {
        root.setPadding(root.getPaddingLeft(), home == null ? safeTop : 0, root.getPaddingRight(), root.getPaddingBottom());
        if (home != null) home.fitTop(safeTop);
        if (top != null) top.fitTop(safeTop);
    }

    private void buildShell() {
        pages = new FrameLayout(this);
        show(pages);
        home = new HomePage(this);
        pages.addView(home.view, new FrameLayout.LayoutParams(-1, -1));
        fitTop();

        if (restorePage.equals("you")) openYou();
        else if (restorePage.equals("requests")) openRequests();
        else if (!restorePage.isEmpty()) openPerson(restorePage);
        restorePage = "";
        askForNotifications();
    }

    private void openPage(Page page) {
        closeTop(false);
        home.clearFocus();
        top = page;
        pages.addView(page.view, new FrameLayout.LayoutParams(-1, -1));
        page.view.setTranslationX(NativeUi.dp(this, 44));
        page.view.setAlpha(0);
        page.view.animate().translationX(0).alpha(1).setDuration(340).setInterpolator(NativeUi.SPRING).withEndAction(this::settlePages).start();
        closePage.setEnabled(true);
    }

    void back() { closeTop(true); }

    private void closeTop(boolean slide) {
        if (top == null) return;
        View leaving = top.view;
        top = null;
        closePage.setEnabled(false);
        home.view.setVisibility(View.VISIBLE);
        WindowCompat.getInsetsController(getWindow(), root).hide(WindowInsetsCompat.Type.ime());
        leaving.animate().cancel();
        FrameLayout holder = pages;
        if (slide) leaving.animate().translationX(NativeUi.dp(this, 64)).alpha(0).setDuration(200).setInterpolator(NativeUi.LEAVE).withEndAction(() -> holder.removeView(leaving)).start();
        else holder.removeView(leaving);
    }

    /** Hides Home once it is fully covered, so TalkBack does not read two pages. */
    private void settlePages() {
        if (home != null) home.view.setVisibility(top == null ? View.VISIBLE : View.INVISIBLE);
    }

    // Messages

    void note(String message) { showNote(message, NativeUi.THEME, 3600); }
    void problem(String message) { showNote(message, NativeUi.OWE, 6000); }

    /** For messages that have to be seen above a sheet, or outside the app. */
    void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }

    private void showNote(String message, int color, long duration) {
        if (message == null || message.isEmpty()) return;
        if (FundshipSheet.isShowing()) {
            toast(message);
            return;
        }
        if (note != null) root.removeView(note);
        TextView view = NativeUi.text(this, message, 16, Color.WHITE, NativeUi.REGULAR);
        view.setPadding(NativeUi.dp(this, 16), NativeUi.dp(this, 12), NativeUi.dp(this, 16), NativeUi.dp(this, 12));
        view.setBackground(NativeUi.shape(this, color, 14));
        view.setMaxWidth(NativeUi.dp(this, 440));
        view.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        int side = NativeUi.dp(this, 24);
        place.setMargins(side, 0, side, NativeUi.dp(this, 20));
        root.addView(view, place);
        note = view;
        view.setAlpha(0);
        view.setTranslationY(NativeUi.dp(this, 14));
        view.animate().alpha(1).translationY(0).setDuration(340).setInterpolator(NativeUi.SPRING).start();
        view.postDelayed(() -> {
            if (note == view) note = null;
            view.animate().alpha(0).setDuration(200).withEndAction(() -> { if (view.getParent() == root) root.removeView(view); }).start();
        }, duration);
    }

    private void askForNotifications() {
        if (Build.VERSION.SDK_INT < 33 || askedForNotifications) return;
        askedForNotifications = true;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS);
    }

    // Your photo

    private void usePhoto(Uri uri) {
        if (uri == null) return;
        photos.execute(() -> {
            String photo = null;
            try { photo = readPhoto(uri); }
            catch (Exception | OutOfMemoryError ignored) { /* Reported below. */ }
            String result = photo;
            handler.post(() -> {
                if (isDestroyed()) return;
                if (result == null) problem("That picture couldn’t be opened.");
                else run("POST", "/profile", Sheets.json("profilePhoto", result), "Photo saved.", ok -> {});
            });
        });
    }

    /** The middle square of the picture, small enough to travel with every sync. */
    private String readPhoto(Uri uri) throws Exception {
        BitmapFactory.Options size = new BitmapFactory.Options();
        size.inJustDecodeBounds = true;
        try (InputStream input = getContentResolver().openInputStream(uri)) { BitmapFactory.decodeStream(input, null, size); }
        int shortest = Math.min(size.outWidth, size.outHeight);
        if (shortest <= 0) return null;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = Math.max(1, Integer.highestOneBit(shortest / PHOTO_SIZE));
        Bitmap source;
        try (InputStream input = getContentResolver().openInputStream(uri)) { source = BitmapFactory.decodeStream(input, null, options); }
        if (source == null) return null;
        int side = Math.min(source.getWidth(), source.getHeight());
        int left = (source.getWidth() - side) / 2;
        int upper = (source.getHeight() - side) / 2;
        Bitmap square = Bitmap.createBitmap(PHOTO_SIZE, PHOTO_SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(square);
        canvas.drawColor(Color.WHITE);
        canvas.drawBitmap(source, new Rect(left, upper, left + side, upper + side), new Rect(0, 0, PHOTO_SIZE, PHOTO_SIZE), new Paint(Paint.FILTER_BITMAP_FLAG));
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        square.compress(Bitmap.CompressFormat.JPEG, 84, output);
        return "data:image/jpeg;base64," + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
    }
}
