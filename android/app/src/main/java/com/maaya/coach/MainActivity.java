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
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.TextView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

/**
 * The window with the live site in it. It shows above the lock screen only from the answer to the end of a call. Until
 * the page says that the call is on, a cover hides it: what is under it can be any page, also an old one, an error or
 * the sign-in.
 */
public class MainActivity extends BridgeActivity {

    private static final String PATH = "path";
    private static final String START_PAGE = "/app/home";
    private static final String CALL_PAGE = "/app/live";

    private static volatile MainActivity current;

    private final Handler timer = new Handler(Looper.getMainLooper());
    private volatile boolean isInFront;
    /** Then the cover is on, or a call. */
    private boolean isOverLock;
    /** The page says so, from the answer to the end. */
    private boolean isCallOn;
    private TextView cover;

    static Intent at(Context context, String path) {
        return new Intent(context, MainActivity.class).putExtra(PATH, path).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    static void answer(Activity from, String call) {
        // Before it comes to the front: Android does not show it above the lock screen otherwise.
        if (current != null) current.waitForCall();
        from.startActivity(at(from, CALL_PAGE + "?call=" + call));
    }

    /** The page has no such call to start, so the window goes back behind the lock. */
    static void hasNoCall(String call) {
        if (current != null && Ringing.isAnswered(call)) current.leaveLock();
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
                String path = Uri.parse(url).getPath();
                // A fresh start can begin with the start page before it gets to the call.
                if (CALL_PAGE.equals(path) || (!isCallOn && START_PAGE.equals(path))) return;
                setCallOn(false);
                leaveLock();
            }
        });
        cover = new TextView(this);
        cover.setText(R.string.connecting);
        cover.setTextColor(getColor(R.color.call_ink));
        cover.setTextSize(24);
        cover.setGravity(Gravity.CENTER);
        cover.setBackgroundColor(getColor(R.color.call));
        // Nothing under it can be touched.
        cover.setClickable(true);
        addContentView(cover, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setCovered(false);
        if (Ringing.isAnswered()) waitForCall();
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

    private void waitForCall() {
        if (isCallOn || cover == null) return;
        setCovered(true);
        isOverLock = true;
        setShowWhenLocked(true);
        setTurnScreenOn(true);
        // When the page says nothing at all.
        timer.removeCallbacksAndMessages(null);
        timer.postDelayed(this::leaveLock, Ringing.ANSWER_MS);
    }

    /** Everything but a call needs an unlocked phone, so Android asks for the PIN now. */
    private void leaveLock() {
        if (!isOverLock) return;
        isOverLock = false;
        timer.removeCallbacksAndMessages(null);
        Ringing.answerIsUsed();
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        boolean isLocked = keyguard.isKeyguardLocked() || keyguard.isDeviceLocked();
        // First the cover, so that the page is not seen while the lock screen comes back.
        setCovered(isLocked);
        if (isLocked) {
            keyguard.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override
                public void onDismissSucceeded() {
                    if (!isOverLock) setCovered(false);
                }
            });
        }
        setShowWhenLocked(false);
        setTurnScreenOn(false);
    }

    private void setCovered(boolean isCovered) {
        cover.setVisibility(isCovered ? View.VISIBLE : View.GONE);
        // A screen reader does not care what is on top.
        bridge.getWebView().setImportantForAccessibility(
            isCovered ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        );
    }

    void setCallOn(boolean isOn) {
        if (isOn == isCallOn) return;
        isCallOn = isOn;
        if (isOn) {
            timer.removeCallbacksAndMessages(null);
            Ringing.answerIsUsed();
            setCovered(false);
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
        if (!isOn) leaveLock();
    }

    @Override
    public void onResume() {
        super.onResume();
        isInFront = true;
        Ringing.stopOnPage(this);
        // In front without that permission means that the phone is unlocked.
        if (!isOverLock && cover != null) setCovered(false);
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
    public void onDestroy() {
        timer.removeCallbacksAndMessages(null);
        if (current == this) current = null;
        CallService.stop(this);
        super.onDestroy();
    }
}
