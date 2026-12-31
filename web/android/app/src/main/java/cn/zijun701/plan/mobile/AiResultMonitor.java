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
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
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
    private static final long HANDOFF_MS = 10_000;
    private static final int MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
    private static final Set<String> seen = new LinkedHashSet<>();
    private static Watch request;
    private static HttpURLConnection activeConnection;
    private static String scope;
    private static volatile boolean appVisible;
    private static Completed deferred;
    private static int pollCount;
    private static int httpStatus;
    private static String phase = "IDLE";
    private static String delivery = "NONE";

    private record Watch(String origin, String session, String turn, String token, long deadline) {}
    private record Result(String turn, String state) {}
    private record Completed(Result result, long expires) {}
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    private boolean polling;
    private Watch serviceWatch;

    static void visible(Context context, boolean visible) {
        synchronized (LOCK) {
            appVisible = visible;
            debug(context, "visibility=" + (visible ? "VISIBLE" : "BACKGROUND"));
            if (visible || deferred == null) return;
            var completed = deferred;
            deferred = null;
            if (SystemClock.elapsedRealtime() < completed.expires) deliver(context, completed.result);
        }
    }

    static boolean diagnosticAllowed(Context context) {
        return BuildConfig.DEBUG && context.getPackageName().endsWith(".regression");
    }

    private static void debug(Context context, String value) {
        if (diagnosticAllowed(context)) Log.d("PlanAiResult", value);
    }

    static org.json.JSONObject diagnostics(Context context) throws org.json.JSONException {
        synchronized (LOCK) {
            return new org.json.JSONObject()
                .put("phase", phase).put("polls", pollCount).put("httpStatus", httpStatus)
                .put("visible", appVisible).put("active", request != null).put("delivery", delivery)
                .put("notificationPermission", ReminderScheduler.permission(context));
        }
    }

    private static void progress(Context context, Watch watch, String value) {
        synchronized (LOCK) {
            if (request != watch) return;
            phase = value;
            debug(context, "phase=" + value + " polls=" + pollCount + " http=" + httpStatus);
        }
    }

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
                deferred = null;
                ReminderScheduler.clearAiResults(context);
            }
            if (seen.contains(key)) return true;
            request = new Watch(origin, session, turn, token, SystemClock.elapsedRealtime() + MAX_WAIT_MS);
            pollCount = 0;
            httpStatus = 0;
            phase = "ARMED";
            delivery = "NONE";
            try {
                ContextCompat.startForegroundService(context, new Intent(context, AiResultMonitor.class));
                if (seen.size() >= 64) seen.remove(seen.iterator().next());
                seen.add(key);
                debug(context, "phase=ARMED");
                return true;
            } catch (RuntimeException unavailable) {
                request = null;
                phase = "START_DENIED";
                debug(context, "phase=START_DENIED");
                return false;
            }
        }
    }

    static void stopWatching(Context context) {
        HttpURLConnection connection;
        synchronized (LOCK) {
            request = null;
            connection = activeConnection;
            scope = null;
            seen.clear();
            deferred = null;
            pollCount = 0;
            httpStatus = 0;
            phase = "STOPPED";
            delivery = "NONE";
            ReminderScheduler.clearAiResults(context);
        }
        if (connection != null) connection.disconnect();
        context.stopService(new Intent(context, AiResultMonitor.class));
    }

    static void dismiss(Context context, String turn) {
        synchronized (LOCK) {
            if (request != null && request.turn.equals(turn)) request = null;
            if (deferred != null && deferred.result.turn.equals(turn)) deferred = null;
            ReminderScheduler.clearAiResult(context, turn);
        }
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        synchronized (LOCK) { serviceWatch = request; }
        if (!ReminderScheduler.permission(this)) {
            progress(this, serviceWatch, "PERMISSION_DENIED");
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            Notification notification = progressNotification();
            if (Build.VERSION.SDK_INT >= 34) startForeground(PROGRESS_NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
            else startForeground(PROGRESS_NOTIFICATION, notification);
        } catch (RuntimeException unavailable) {
            progress(this, serviceWatch, "FOREGROUND_DENIED");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!polling) {
            polling = true;
            progress(this, serviceWatch, "SERVICE_ACTIVE");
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
        synchronized (LOCK) {
            watch = request;
            if (watch != null) {
                pollCount++;
                httpStatus = 0;
            }
        }
        if (watch == null) { stopIfIdle(); return; }
        if (SystemClock.elapsedRealtime() >= watch.deadline) {
            progress(this, watch, "EXPIRED");
            finish(watch, null);
            return;
        }
        if (!ReminderScheduler.permission(this)) {
            progress(this, watch, "PERMISSION_DENIED");
            finish(watch, null);
            return;
        }
        progress(this, watch, "POLL_STARTED");
        Result result = null;
        try { result = readStatus(watch); }
        catch (SocketTimeoutException ignored) { progress(this, watch, "NETWORK_TIMEOUT"); }
        catch (ResponseLimit ignored) { progress(this, watch, "RESPONSE_LIMIT"); }
        catch (android.util.MalformedJsonException | IllegalStateException ignored) { progress(this, watch, "INVALID_JSON"); }
        catch (SecurityException ignored) { progress(this, watch, "NETWORK_RESTRICTED"); }
        catch (IOException ignored) { progress(this, watch, "NETWORK_IO"); }
        catch (RuntimeException ignored) { progress(this, watch, "POLL_ERROR"); }
        if (result != null) finish(watch, result);
        else if (!worker.isShutdown()) worker.schedule(this::poll, 2500, TimeUnit.MILLISECONDS);
    }

    private void finish(Watch watch, Result result) {
        main.post(() -> {
            synchronized (LOCK) {
                if (request == watch) {
                    request = null;
                    long now = SystemClock.elapsedRealtime();
                    if (result != null && result.turn != null && now < watch.deadline) {
                        if (appVisible) {
                            // The last poll can complete while the user presses Home, before onStop.
                            // An app read, account change or opt-out invalidates this short handoff.
                            deferred = new Completed(result, Math.min(watch.deadline, now + HANDOFF_MS));
                            delivery = "FOREGROUND_HANDOFF";
                            debug(this, "delivery=FOREGROUND_HANDOFF");
                        } else deliver(this, result);
                    }
                }
            }
            stopIfIdle();
        });
    }

    private static void deliver(Context context, Result result) {
        try {
            delivery = ReminderScheduler.showAiResult(context, result.turn, result.state) ? "POSTED" : "NOT_ALLOWED";
        } catch (RuntimeException ignored) {
            delivery = "OS_DELIVERY_ERROR";
        }
        debug(context, "delivery=" + delivery);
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
        Watch watch;
        synchronized (LOCK) { watch = request; }
        if (watch != null) {
            progress(this, watch, "OS_TIMEOUT");
            finish(watch, null);
        } else stopIfIdle();
    }

    @Override public void onDestroy() {
        HttpURLConnection connection = null;
        synchronized (LOCK) {
            if (request == serviceWatch) {
                request = null;
                connection = activeConnection;
            }
        }
        if (connection != null) connection.disconnect();
        worker.shutdownNow();
        super.onDestroy();
    }

    private Result readStatus(Watch watch) throws IOException {
        String path = "/api/ai/sessions/" + watch.session;
        var endpoint = TransportRules.target(watch.origin, path, null);
        var connection = (HttpURLConnection) endpoint.toURL().openConnection();
        connection.setRequestMethod("GET");
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(4000);
        connection.setReadTimeout(4000);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Accept-Encoding", "identity");
        connection.setRequestProperty("Authorization", "Bearer " + watch.token);
        synchronized (LOCK) {
            if (request != watch) return new Result(null, null);
            activeConnection = connection;
        }
        try {
            int status = connection.getResponseCode();
            synchronized (LOCK) { if (request == watch) httpStatus = status; }
            if (status == 401 || status == 403 || status == 404) {
                progress(this, watch, "ACCESS_ENDED");
                return new Result(null, null);
            }
            if (status != 200) {
                progress(this, watch, "HTTP_RETRY");
                return null;
            }
            String contentType = connection.getContentType();
            if (contentType != null && !contentType.startsWith("application/json")) {
                progress(this, watch, "UNEXPECTED_CONTENT_TYPE");
                return null;
            }
            long limit = Math.min(watch.deadline, SystemClock.elapsedRealtime() + 6000);
            var body = new BoundedResponse(connection.getInputStream(), limit);
            try (var json = new JsonReader(new InputStreamReader(body, StandardCharsets.UTF_8))) {
                return findResult(json, watch);
            }
        } finally {
            connection.disconnect();
            synchronized (LOCK) {
                if (activeConnection == connection) activeConnection = null;
            }
        }
    }

    private Result findResult(JsonReader json, Watch watch) throws IOException {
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
                    if (json.peek() != JsonToken.BEGIN_ARRAY) { json.skipValue(); break; }
                    json.beginArray();
                    while (json.hasNext()) {
                        if (json.peek() != JsonToken.BEGIN_OBJECT) { json.skipValue(); continue; }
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
                            if (id.equals(watch.turn)) selected = last;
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
        if (!watch.session.equals(session)) {
            progress(this, watch, "SESSION_MISMATCH");
            return null;
        }
        if (watch.turn.startsWith("automation-") && hasLongPlan && !automationRunning && !activeTurn) selected = last;
        if (selected == null) {
            progress(this, watch, watch.turn.startsWith("automation-") ? "AUTOMATION_WAIT" : "TURN_NOT_FOUND");
            return null;
        }
        if (!terminal(selected.state)) {
            progress(this, watch, "QUEUED".equals(selected.state) || "RUNNING".equals(selected.state) ? selected.state : "UNRECOGNIZED_STATE");
            return null;
        }
        progress(this, watch, selected.state);
        return selected;
    }

    private static String string(JsonReader json) throws IOException {
        if (json.peek() == JsonToken.STRING) return json.nextString();
        json.skipValue();
        return null;
    }

    private static final class ResponseLimit extends IOException {}

    private static final class BoundedResponse extends FilterInputStream {
        private final long deadline;
        private int remaining = MAX_RESPONSE_BYTES;
        BoundedResponse(InputStream input, long deadline) { super(input); this.deadline = deadline; }

        @Override public int read() throws IOException {
            ensureBudget();
            int value = in.read();
            if (value != -1) remaining--;
            return value;
        }

        @Override public int read(byte[] bytes, int offset, int length) throws IOException {
            if (length == 0) return 0;
            ensureBudget();
            int count = in.read(bytes, offset, Math.min(length, remaining));
            if (count > 0) remaining -= count;
            return count;
        }

        private void ensureBudget() throws ResponseLimit {
            if (remaining <= 0 || SystemClock.elapsedRealtime() >= deadline) throw new ResponseLimit();
        }
    }
    static boolean id(String value) {
        return value != null && value.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}");
    }
    private static boolean terminal(String state) {
        return "SUCCEEDED".equals(state) || "FAILED".equals(state) || "UNKNOWN".equals(state) || "CANCELLED".equals(state);
    }
}
