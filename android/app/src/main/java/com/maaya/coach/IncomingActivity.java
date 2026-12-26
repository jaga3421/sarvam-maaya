package com.maaya.coach;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

/** The ringing screen, over the lock screen. The sound comes from the notification behind it. */
public class IncomingActivity extends Activity {

    static final String ANSWER = "answer";

    private final Handler timer = new Handler(Looper.getMainLooper());
    private String call;
    private String ticket;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.incoming);
        findViewById(R.id.answer).setOnClickListener(view -> Ringing.answer(this, call));
        findViewById(R.id.decline).setOnClickListener(view -> Ringing.decline(getApplicationContext(), call, ticket, () -> {}));
        Ringing.opened(this);
        timer.postDelayed(this::finish, Ringing.RING_MS);
        read(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        read(intent);
    }

    private void read(Intent intent) {
        call = intent.getStringExtra(Ringing.CALL);
        ticket = intent.getStringExtra(Ringing.TICKET);
        if (intent.getBooleanExtra(ANSWER, false)) Ringing.answer(this, call);
    }

    boolean shows(String other) {
        return other.equals(call);
    }

    @Override
    protected void onDestroy() {
        timer.removeCallbacksAndMessages(null);
        Ringing.closed(this);
        super.onDestroy();
    }
}
