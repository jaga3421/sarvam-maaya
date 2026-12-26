package com.maaya.coach;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.tasks.Task;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

/** What the pages can ask of the phone. The other side is src/features/push/phone.ts. */
@CapacitorPlugin(
    name = "Phone",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class PhonePlugin extends Plugin {

    @PluginMethod
    public void state(PluginCall call) {
        boolean notifies = Ringing.isAllowed(getContext());
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        call.resolve(new JSObject()
            // Built with the Firebase file of the owner.
            .put("canRing", !FirebaseApp.getApps(getContext()).isEmpty())
            .put("notifications", notifies ? "granted" : canAsk("notifications") ? "default" : "denied")
            .put("microphone", getPermissionState("microphone") == PermissionState.GRANTED ? "granted" : canAsk("microphone") ? "default" : "denied")
            // Without it a call still rings, as a notification with two buttons and not as a whole screen.
            .put("fullScreen", Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || manager.canUseFullScreenIntent())
        );
    }

    /** Before Android 13 there is no question about notifications, only the settings. */
    private boolean canAsk(String alias) {
        if (alias.equals("notifications") && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return false;
        PermissionState state = getPermissionState(alias);
        // Given once and turned off in the settings: only the settings can turn it on again.
        return state != PermissionState.DENIED && state != PermissionState.GRANTED;
    }

    /** Asks for notifications and the microphone together: nobody can answer that question on a locked phone later. */
    @PluginMethod
    public void allow(PluginCall call) {
        boolean asksForBoth = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU;
        requestPermissionForAliases(asksForBoth ? new String[] { "notifications", "microphone" } : new String[] { "microphone" }, call, "allowed");
    }

    @PermissionCallback
    private void allowed(PluginCall call) {
        state(call);
    }

    /** Opens the page of the phone's settings for one of them. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        String what = call.getString("what", "");
        Uri app = Uri.parse("package:" + getContext().getPackageName());
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app);
        if ("fullScreen".equals(what) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app);
        } else if ("notifications".equals(what)) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        }
        try {
            getActivity().startActivity(intent);
        } catch (ActivityNotFoundException e) {
            // Some makers leave that page out.
            getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app));
        }
        call.resolve();
    }

    /** The address of this app at Firebase. */
    @PluginMethod
    public void token(PluginCall call) {
        if (hasFirebase(call)) resolveToken(call, FirebaseMessaging.getInstance().getToken());
    }

    /** Gives up the address, so that a ring to it goes nowhere. */
    @PluginMethod
    public void dropToken(PluginCall call) {
        if (!hasFirebase(call)) return;
        FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener(done -> {
            if (done.isSuccessful()) call.resolve();
            else call.reject("no answer");
        });
    }

    private boolean hasFirebase(PluginCall call) {
        if (!FirebaseApp.getApps(getContext()).isEmpty()) return true;
        call.reject("no Firebase");
        return false;
    }

    private void resolveToken(PluginCall call, Task<String> task) {
        task.addOnCompleteListener(done -> {
            if (done.isSuccessful()) call.resolve(new JSObject().put("token", done.getResult()));
            else call.reject("no answer");
        });
    }

    /** Takes away every notification of the app. */
    @PluginMethod
    public void clear(PluginCall call) {
        NotificationManagerCompat.from(getContext()).cancelAll();
        call.resolve();
    }

    /** The page shows this call itself now. Says whether the person has answered it already. */
    @PluginMethod
    public void showsCall(PluginCall call) {
        String id = call.getString("call", "");
        boolean isAnswered = Ringing.isAnswered(id);
        getActivity().runOnUiThread(() -> Ringing.showsOnPage(getContext(), id));
        call.resolve(new JSObject().put("isAnswered", isAnswered));
    }

    /** The page was opened for this call and has nothing to answer: it is over, or could not be loaded. */
    @PluginMethod
    public void hasNoCall(PluginCall call) {
        String id = call.getString("call", "");
        getActivity().runOnUiThread(() -> MainActivity.hasNoCall(id));
        call.resolve();
    }

    /** From the answer until the call is over. `usesMic` when the coach listens. May come twice. */
    @PluginMethod
    public void callOn(PluginCall call) {
        boolean usesMic = Boolean.TRUE.equals(call.getBoolean("usesMic", false));
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).setCallOn(true);
            if (usesMic) CallService.start(getContext());
            call.resolve();
        });
    }

    /** What to do about pain stays above the lock screen after a call, until the page closes it. */
    @PluginMethod
    public void showsAdvice(PluginCall call) {
        boolean isOn = Boolean.TRUE.equals(call.getBoolean("isOn", false));
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).setAdviceOn(isOn);
            call.resolve();
        });
    }

    /** "Call 112" on a locked phone. The normal dialler would stay behind the lock, and this one of Android does not. */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        if (!"tel".equals(url.getScheme()) || !getContext().getSystemService(KeyguardManager.class).isKeyguardLocked()) return null;
        try {
            getActivity().startActivity(new Intent("android.intent.action.DIAL_EMERGENCY", url));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return null;
        }
    }

    @PluginMethod
    public void callOff(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).setCallOn(false);
            call.resolve();
        });
    }
}
