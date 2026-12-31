package cn.zijun701.plan.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.JsonReader;
import android.util.JsonToken;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** A bounded, opt-in bridge for a job already admitted by the server. */
public final class AiResultMonitor extends Service {
    private static final Object LOCK = new Object();
    private static final String CHANNEL = "plan-ai-wait-v1";
    private static final int PROGRESS_NOTIFICATION = 1703;
    private static final long MAX_WAIT_MS = 140_000;
    private static final Set<String> seen = new LinkedHashSet<>();
    private static Watch request;
    private static HttpURLConnection activeConnection;
    private static String scope;
    private static volatile boolean appVisible;

    private record Watch(String origin, String session, String turn, String token, long deadline) {}
    private record Result(String turn, String state) {}
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    private boolean polling;

    static void visible(boolean visible) { appVisible = visible; }

    static boolean watch(Context context, String origin, String owner, String session, String turn, String token) {
        if (!appVisible || !ReminderScheduler.permission(context) || !id(owner) || !id(session)
                || !(id(turn) || turn != null && turn.matches("automation-[0-9]{1,16}"))
                || token == null || token.length() > 4096 || !token.matches("[A-Za-z0-9._~-]+")) return false;
        String nextScope = TransportRules.server(origin, BuildConfig.DEBUG) + "|" + owner;
        String key = session + "/" + turn;
        synchronized (LOCK) {
            if (!nextScope.equals(scope)) {
                seen.clear();
                scope = nextScope;
                ReminderScheduler.clearAiResults(context);
            }
            if (seen.contains(key)) return true;
            request = new Watch(origin, session, turn, token, SystemClock.elapsedRealtime() + MAX_WAIT_MS);
            try {
                ContextCompat.startForegroundService(context, new Intent(context, AiResultMonitor.class));
                if (seen.size() >= 64) seen.remove(seen.iterator().next());
                seen.add(key);
                return true;
            } catch (RuntimeException unavailable) {
                request = null;
                return false;
            }
        }
    }

    static void stopWatching(Context context) {
        synchronized (LOCK) {
            request = null;
            if (activeConnection != null) activeConnection.disconnect();
            scope = null;
            seen.clear();
            ReminderScheduler.clearAiResults(context);
            context.stopService(new Intent(context, AiResultMonitor.class));
        }
    }

    static void dismiss(Context context, String turn) {
        synchronized (LOCK) {
            if (request != null && request.turn.equals(turn)) request = null;
            ReminderScheduler.clearAiResult(context, turn);
        }
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (!ReminderScheduler.permission(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            Notification notification = progressNotification();
            if (Build.VERSION.SDK_INT >= 34) startForeground(PROGRESS_NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
            else startForeground(PROGRESS_NOTIFICATION, notification);
        } catch (RuntimeException unavailable) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!polling) {
            polling = true;
            worker.execute(this::poll);
        }
        return START_NOT_STICKY;
    }

    private Notification progressNotification() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "AI 后台等待", NotificationManager.IMPORTANCE_LOW);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        return new NotificationCompat.Builder(this, CHANNEL).setSmallIcon(R.drawable.plan_notification_icon)
            .setContentTitle("等待 AI 规划结果").setSilent(true).setOngoing(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).build();
    }

    private void poll() {
        Watch watch;
        synchronized (LOCK) { watch = request; }
        if (watch == null) { stopIfIdle(); return; }
        if (SystemClock.elapsedRealtime() >= watch.deadline || !ReminderScheduler.permission(this)) {
            finish(watch, null);
            return;
        }
        Result result = null;
        try { result = readStatus(watch); }
        catch (Exception ignored) { /* Temporary connection or parse failure. No response or token is logged. */ }
        if (result != null) finish(watch, result);
        else if (!worker.isShutdown()) worker.schedule(this::poll, 2500, TimeUnit.MILLISECONDS);
    }

    private void finish(Watch watch, Result result) {
        synchronized (LOCK) {
            if (request == watch) {
                request = null;
                if (result != null && result.turn != null && !appVisible && SystemClock.elapsedRealtime() < watch.deadline) {
                    ReminderScheduler.showAiResult(this, result.turn, result.state);
                }
            }
        }
        stopIfIdle();
    }

    private void stopIfIdle() {
        main.post(() -> {
            synchronized (LOCK) {
                if (request == null) {
                    polling = false;
                    stopForeground(STOP_FOREGROUND_REMOVE);
                    stopSelf();
                } else if (!worker.isShutdown()) {
                    worker.execute(this::poll);
                }
            }
        });
    }

    @Override public void onTimeout(int startId) {
        stopWatching(this);
    }

    @Override public void onDestroy() {
        synchronized (LOCK) {
            request = null;
            if (activeConnection != null) activeConnection.disconnect();
        }
        worker.shutdownNow();
        super.onDestroy();
    }

    private Result readStatus(Watch watch) throws Exception {
        String path = "/api/ai/sessions/" + watch.session;
        var endpoint = TransportRules.target(watch.origin, path, null);
        var connection = (HttpURLConnection) endpoint.toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(4000);
        connection.setReadTimeout(4000);
        connection.setRequestProperty("Authorization", "Bearer " + watch.token);
        synchronized (LOCK) {
            if (request != watch) return new Result(null, null);
            activeConnection = connection;
        }
        try {
            int status = connection.getResponseCode();
            if (status == 401 || status == 403 || status == 404) return new Result(null, null);
            if (status != 200) return null;
            try (JsonReader json = new JsonReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                return findResult(json, watch.session, watch.turn);
            }
        } finally {
            connection.disconnect();
            synchronized (LOCK) {
                if (activeConnection == connection) activeConnection = null;
            }
        }
    }

    private static Result findResult(JsonReader json, String expectedSession, String expectedTurn) throws Exception {
        String session = null;
        Result selected = null;
        Result last = null;
        boolean activeTurn = false;
        boolean automationRunning = false;
        boolean hasLongPlan = false;
        json.beginObject();
        while (json.hasNext()) {
            switch (json.nextName()) {
                case "id" -> session = string(json);
                case "turns" -> {
                    json.beginArray();
                    while (json.hasNext()) {
                        String id = null;
                        String state = null;
                        json.beginObject();
                        while (json.hasNext()) {
                            switch (json.nextName()) {
                                case "id" -> id = string(json);
                                case "state" -> state = string(json);
                                default -> json.skipValue();
                            }
                        }
                        json.endObject();
                        if ("QUEUED".equals(state) || "RUNNING".equals(state)) activeTurn = true;
                        if (id(id)) {
                            last = new Result(id, state);
                            if (id.equals(expectedTurn)) selected = last;
                        }
                    }
                    json.endArray();
                }
                case "longPlan" -> {
                    if (json.peek() == JsonToken.BEGIN_OBJECT) {
                        hasLongPlan = true;
                        json.beginObject();
                        while (json.hasNext()) {
                            if ("autoState".equals(json.nextName())) automationRunning = "RUNNING".equals(string(json));
                            else json.skipValue();
                        }
                        json.endObject();
                    } else json.skipValue();
                }
                default -> json.skipValue();
            }
        }
        json.endObject();
        if (!expectedSession.equals(session)) return null;
        if (expectedTurn.startsWith("automation-") && hasLongPlan && !automationRunning && !activeTurn) selected = last;
        return selected != null && terminal(selected.state) ? selected : null;
    }

    private static String string(JsonReader json) throws Exception {
        if (json.peek() == JsonToken.STRING) return json.nextString();
        json.skipValue();
        return null;
    }
    static boolean id(String value) {
        return value != null && value.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}");
    }
    private static boolean terminal(String state) {
        return "SUCCEEDED".equals(state) || "FAILED".equals(state) || "UNKNOWN".equals(state) || "CANCELLED".equals(state);
    }
}
