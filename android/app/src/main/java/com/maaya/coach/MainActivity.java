package com.maaya.coach;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

/**
 * The window with the live site in it. It shows over the lock screen only for a call: from the answer until the person
 * leaves the page of the call, or the screen turns off after it.
 */
public class MainActivity extends BridgeActivity {

    private static final String PATH = "path";
    private static final String CALL_PAGE = "/app/live";

    private static volatile MainActivity current;

    private final Handler timer = new Handler(Looper.getMainLooper());
    private volatile boolean isInFront;
    private boolean isOverLock;
    /** The page says so, from the answer to the end. */
    private boolean isCallOn;

    static Intent at(Context context, String path) {
        return new Intent(context, MainActivity.class).putExtra(PATH, path).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    static void answer(Activity from, String call) {
        // Before it comes to the front: Android does not show it over the lock screen otherwise.
        if (current != null) current.showOverLock();
        from.startActivity(at(from, CALL_PAGE + "?call=" + call));
    }

    static boolean isInFront() {
        return current != null && current.isInFront;
    }

    /** Tells the page that somebody hung up in the notification. */
    static void hangUp() {
        if (current != null && current.bridge != null) current.bridge.triggerWindowJSEvent("phone:hangup");
    }

    @Override
    public void onCreate(Bundle state) {
        current = this;
        registerPlugin(PhonePlugin.class);
        if (Ringing.isAnswered()) showOverLock();
        else hideFromLock();
        super.onCreate(state);
        if (bridge == null) return;
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                // A call ends with its page, also when that is only loaded again.
                setCallOn(false);
            }

            /** Our pages change the address without a new load, and only this hears of it. */
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                super.doUpdateVisitedHistory(view, url, isReload);
                // The first page of a fresh start can come before the page of the call.
                if (!CALL_PAGE.equals(Uri.parse(url).getPath()) && !Ringing.isAnswered()) leaveCall();
            }
        });
    }

    /** Also called for the intent of a fresh start. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String path = intent.getStringExtra(PATH);
        boolean isOld = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        // Other apps can start this activity too, so it goes only to pages of the app, and never away from a call.
        if (bridge == null || path == null || !path.startsWith("/app/") || isOld || isCallOn) return;
        bridge.getWebView().loadUrl(bridge.getServerUrl() + path);
    }

    private void showOverLock() {
        isOverLock = true;
        setShowWhenLocked(true);
        setTurnScreenOn(true);
        // When the page never gets to the call, for example without a session.
        timer.removeCallbacksAndMessages(null);
        timer.postDelayed(() -> {
            if (!isCallOn) hideFromLock();
        }, Ringing.ANSWER_MS);
    }

    private void hideFromLock() {
        isOverLock = false;
        setShowWhenLocked(false);
        setTurnScreenOn(false);
    }

    /** The other pages need an unlocked phone, so Android asks for the PIN now. */
    private void leaveCall() {
        if (!isOverLock) return;
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (keyguard.isKeyguardLocked()) keyguard.requestDismissKeyguard(this, null);
        hideFromLock();
    }

    void setCallOn(boolean isOn) {
        if (isOn == isCallOn) return;
        isCallOn = isOn;
        if (isOn) {
            Ringing.answerIsUsed();
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            CallService.stop(this);
        }
        // The page of a call is dark, and so are the edges beside the bars of the phone.
        getWindow().getDecorView().setBackgroundColor(getColor(isOn ? R.color.call : R.color.page));
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(!isOn);
        bars.setAppearanceLightNavigationBars(!isOn);
    }

    @Override
    public void onResume() {
        super.onResume();
        isInFront = true;
        // Without a PIN, or while the phone trusts its surroundings, this unlocks it. With a PIN it would ask for it in the
        // middle of the call, so then the call goes on above the lock screen.
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (isOverLock && keyguard.isKeyguardLocked() && !keyguard.isDeviceLocked()) keyguard.requestDismissKeyguard(this, null);
    }

    @Override
    public void onPause() {
        isInFront = false;
        super.onPause();
    }

    @Override
    public void onStop() {
        super.onStop();
        // The call is over and the screen has turned off.
        if (isOverLock && !isCallOn && !Ringing.isAnswered()) hideFromLock();
    }

    @Override
    public void onDestroy() {
        timer.removeCallbacksAndMessages(null);
        if (current == this) current = null;
        CallService.stop(this);
        super.onDestroy();
    }
}
