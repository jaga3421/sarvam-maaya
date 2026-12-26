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
    private boolean isAnswered;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.incoming);
        findViewById(R.id.answer).setOnClickListener(view -> answer());
        findViewById(R.id.decline).setOnClickListener(view -> Ringing.decline(getApplicationContext(), call, ticket, () -> {}));
        Ringing.opened(this);
        timer.postDelayed(this::finish, Ringing.RING_MS);
        read(getIntent());
        // Not when Android makes this screen again: that answer is old.
        if (state == null) answerAtOnce(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        read(intent);
        answerAtOnce(intent);
    }

    private void read(Intent intent) {
        call = intent.getStringExtra(Ringing.CALL);
        ticket = intent.getStringExtra(Ringing.TICKET);
        isAnswered = false;
    }

    private void answerAtOnce(Intent intent) {
        if (intent.getBooleanExtra(ANSWER, false)) answer();
    }

    private void answer() {
        isAnswered = true;
        Ringing.answer(this, call);
    }

    /** The app is on top now. */
    @Override
    protected void onStop() {
        super.onStop();
        if (isAnswered) finish();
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
