package com.maaya.coach;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebBackForwardList;
import android.webkit.WebView;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

/**
 * The window with the live site in it. It shows above the lock screen only from the answer to the end of a call. Until
 * the page says that the call is on, a cover hides it: what is under it can be any page, also an old one, an error or
 * the sign-in.
 *
 * What to do about pain is the one exception. Somebody may be in trouble, so it stays above the lock screen after the
 * call until it is closed. It can also come a moment after the end, so the window waits for it, covered again.
 */
public class MainActivity extends BridgeActivity {

    private static final String PATH = "path";
    private static final String START_PAGE = "/app/home";
    private static final String CALL_PAGE = "/app/live";

    /** The page looks for a late report for 30 seconds. */
    private static final long LATE_MS = 35_000;
    private static final long ADVICE_MS = 30 * 60_000;

    private static volatile MainActivity current;

    private final Handler timer = new Handler(Looper.getMainLooper());
    private volatile boolean isInFront;
    /** Then the cover is on, or a call, or the advice about pain. */
    private boolean isOverLock;
    /** The call is over, and the window is still above the lock screen. */
    private boolean isAfterCall;
    /** The page shows what to do about pain, or asks about it. */
    private boolean isAdviceOn;
    /** The page says so, from the answer to the end. */
    private boolean isCallOn;
    private TextView cover;
    private final BroadcastReceiver unlocked = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            // Nothing to wait for any more.
            if (isAfterCall) leaveLock();
        }
    };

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
                isAdviceOn = false;
                // A call ends with its page, also when that is only loaded again.
                if (!isWaiting()) leaveCall();
            }

            /** Our pages change the address without a new load, and only this hears of it. */
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                super.doUpdateVisitedHistory(view, url, isReload);
                String path = Uri.parse(url).getPath();
                // A fresh start can begin with the start page before it gets to the call.
                if (CALL_PAGE.equals(path) || (isWaiting() && START_PAGE.equals(path))) return;
                leaveCall();
            }
        });
        cover = new TextView(this);
        cover.setTextColor(getColor(R.color.call_ink));
        cover.setTextSize(24);
        cover.setGravity(Gravity.CENTER);
        cover.setBackgroundColor(getColor(R.color.call));
        // It takes every touch, so nothing under it can be used.
        cover.setOnClickListener(view -> {
            if (isAfterCall) leaveLock();
        });
        addContentView(cover, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setCovered(false);
        ContextCompat.registerReceiver(this, unlocked, new IntentFilter(Intent.ACTION_USER_PRESENT), ContextCompat.RECEIVER_NOT_EXPORTED);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                goBack();
            }
        });
        if (Ringing.isAnswered()) waitForCall();
    }

    /**
     * Back goes one step back in the pages, which also closes a sheet. Without this, Android would leave the app from every
     * page. The start page is the first one, whatever came before it, such as the sign-in.
     */
    private void goBack() {
        // Above the lock screen there is nothing to go back to, and a call goes on.
        if (isOverLock) {
            if (isAfterCall && !isAdviceOn) leaveLock();
            return;
        }
        WebView view = bridge.getWebView();
        WebBackForwardList pages = view.copyBackForwardList();
        int at = pages.getCurrentIndex();
        String path = at > 0 ? Uri.parse(pages.getItemAtIndex(at).getUrl()).getPath() : null;
        // A sheet has an entry of its own with the same address.
        boolean isStart = START_PAGE.equals(path) && !START_PAGE.equals(Uri.parse(pages.getItemAtIndex(at - 1).getUrl()).getPath());
        if (isCallOn || at <= 0 || isStart) moveTaskToBack(true);
        else view.goBack();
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
        cover.setText(R.string.connecting);
        setCovered(true);
        isOverLock = true;
        isAfterCall = false;
        setShowWhenLocked(true);
        setTurnScreenOn(true);
        // When the page says nothing at all.
        timer.removeCallbacksAndMessages(null);
        timer.postDelayed(this::leaveLock, Ringing.ANSWER_MS);
    }

    /** Answered, and the page has not started the call yet. */
    private boolean isWaiting() {
        return isOverLock && !isCallOn && !isAfterCall;
    }

    /** The page opens or closes what to do about pain. */
    void setAdviceOn(boolean isOn) {
        isAdviceOn = isOn;
        if (!isAfterCall) return;
        if (isOn) stayAfterCall();
        else leaveLock();
    }

    private void stayAfterCall() {
        isAfterCall = true;
        // The screen may turn off now. Turned on again by the person, it still shows this.
        setTurnScreenOn(false);
        cover.setText(R.string.call_over);
        setCovered(!isAdviceOn);
        timer.removeCallbacksAndMessages(null);
        timer.postDelayed(this::leaveLock, isAdviceOn ? ADVICE_MS : LATE_MS);
    }

    private void leaveCall() {
        setCallOn(false);
        leaveLock();
    }

    private boolean isLocked() {
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        return keyguard.isKeyguardLocked() || keyguard.isDeviceLocked();
    }

    /** Everything else needs an unlocked phone, so Android asks for the PIN now. */
    private void leaveLock() {
        if (!isOverLock) return;
        isOverLock = false;
        isAfterCall = false;
        timer.removeCallbacksAndMessages(null);
        Ringing.answerIsUsed();
        boolean isLocked = isLocked();
        // First the cover, so that the page is not seen while the lock screen comes back.
        setCovered(isLocked);
        if (isLocked) {
            getSystemService(KeyguardManager.class).requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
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
        if (isOn || !isOverLock) return;
        if (isLocked()) stayAfterCall();
        else leaveLock();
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
        if (cover != null) unregisterReceiver(unlocked);
        CallService.stop(this);
        super.onDestroy();
    }
}
