package cn.zijun701.plan.mobile;

import android.content.Context;
import android.os.SystemClock;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.Log;
import androidx.core.app.NotificationManagerCompat;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** Best-effort polling while a user-authorized app process may run in the background. */
final class AiResultMonitor {
    private static final Object LOCK = new Object();
    private static final int LEGACY_WAIT_NOTIFICATION = 1703;
    private static final long MAX_WAIT_MS = 140_000;
    private static final int MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
    // The first arm determines expiry. A zero value marks a terminal result or an explicit read.
    private static final Map<String, Long> deadlines = new LinkedHashMap<>();
    private static final ScheduledThreadPoolExecutor worker = new ScheduledThreadPoolExecutor(1, task -> {
        Thread thread = new Thread(task, "plan-ai-result");
        thread.setDaemon(true);
        return thread;
    });

    static { worker.setRemoveOnCancelPolicy(true); }

    private static Watch request;
    private static ScheduledFuture<?> scheduled;
    private static HttpURLConnection activeConnection;
    private static String scope;
    private static boolean appVisible;
    private static int pollCount;
    private static int httpStatus;
    private static String phase = "IDLE";
    private static String delivery = "NONE";

    private record Watch(String origin, String session, String turn, String token, long deadline) {
        String key() { return session + "/" + turn; }
    }
    private record Result(String turn, String state) {}

    private AiResultMonitor() {}

    static void visible(Context context, boolean visible) {
        synchronized (LOCK) {
            if (visible == appVisible) return;
            appVisible = visible;
            debug(context, "visibility=" + (visible ? "VISIBLE" : "BACKGROUND"));
            if (visible) {
                // Remove an old R4 wait notice after an update. Real result notices have a different ID.
                NotificationManagerCompat.from(context).cancel(LEGACY_WAIT_NOTIFICATION);
                if (request != null) {
                    cancelPending();
                    phase = "FOREGROUND_RECONCILE";
                    debug(context, "phase=FOREGROUND_RECONCILE");
                }
            } else if (request != null) {
                schedule(context.getApplicationContext(), request, 0);
            }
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
                .put("notificationPermission", ReminderScheduler.permission(context))
                .put("backgroundMode", "BEST_EFFORT");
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
        if (!ReminderScheduler.permission(context) || !id(owner) || !id(session)
                || !(id(turn) || turn != null && turn.matches("automation-[0-9]{1,16}"))
                || token == null || token.length() > 4096 || !token.matches("[A-Za-z0-9._~-]+")) return false;
        String server = TransportRules.server(origin, BuildConfig.DEBUG);
        String nextScope = server + "|" + owner;
        String key = session + "/" + turn;
        synchronized (LOCK) {
            if (!appVisible) return false;
            if (!nextScope.equals(scope)) {
                cancelPending();
                deadlines.clear();
                scope = nextScope;
                ReminderScheduler.clearAiResults(context);
            }
            long now = SystemClock.elapsedRealtime();
            long expiry = deadlines.computeIfAbsent(key, ignored -> now + MAX_WAIT_MS);
            if (deadlines.size() > 64) deadlines.remove(deadlines.keySet().iterator().next());
            if (expiry == 0 || now >= expiry) return false;
            if (request != null && request.key().equals(key)) return true;
            request = new Watch(server, session, turn, token, expiry);
            pollCount = 0;
            httpStatus = 0;
            phase = "ARMED";
            delivery = "NONE";
            // While visible, the WebView owns reconciliation. This timer only expires a watch
            // that never goes to the background, so the short-lived credential cannot linger.
            schedule(context.getApplicationContext(), request, expiry - now);
            debug(context, "phase=ARMED");
            return true;
        }
    }

    static void stopWatching(Context context) {
        HttpURLConnection connection;
        synchronized (LOCK) {
            cancelPending();
            connection = activeConnection;
            scope = null;
            deadlines.clear();
            pollCount = 0;
            httpStatus = 0;
            phase = "STOPPED";
            delivery = "NONE";
            ReminderScheduler.clearAiResults(context);
        }
        if (connection != null) connection.disconnect();
    }

    static void dismiss(Context context, String turn) {
        if (!id(turn)) return;
        synchronized (LOCK) {
            deadlines.replaceAll((key, expiry) -> key.endsWith("/" + turn) ? 0L : expiry);
            if (request != null && request.turn.equals(turn)) cancelPending();
            ReminderScheduler.clearAiResult(context, turn);
        }
    }

    private static void cancelPending() {
        request = null;
        if (scheduled != null) scheduled.cancel(false);
        scheduled = null;
    }

    private static void schedule(Context context, Watch watch, long delay) {
        if (scheduled != null) scheduled.cancel(false);
        scheduled = worker.schedule(() -> poll(context, watch), delay, TimeUnit.MILLISECONDS);
    }

    private static void poll(Context context, Watch watch) {
        synchronized (LOCK) {
            if (request != watch) return;
            scheduled = null;
            long remaining = watch.deadline - SystemClock.elapsedRealtime();
            if (remaining <= 0) {
                progress(context, watch, "EXPIRED");
                cancelPending();
                return;
            }
            if (appVisible) {
                schedule(context, watch, remaining);
                return;
            }
            if (!ReminderScheduler.permission(context)) {
                progress(context, watch, "PERMISSION_DENIED");
                cancelPending();
                return;
            }
            pollCount++;
            httpStatus = 0;
        }
        progress(context, watch, "POLL_STARTED");

        Result result = null;
        try { result = readStatus(context, watch); }
        catch (SocketTimeoutException ignored) { progress(context, watch, "NETWORK_TIMEOUT"); }
        catch (ResponseLimit ignored) { progress(context, watch, "RESPONSE_LIMIT"); }
        catch (android.util.MalformedJsonException | IllegalStateException ignored) { progress(context, watch, "INVALID_JSON"); }
        catch (SecurityException ignored) { progress(context, watch, "NETWORK_RESTRICTED"); }
        catch (IOException ignored) { progress(context, watch, "NETWORK_IO"); }
        catch (RuntimeException ignored) { progress(context, watch, "POLL_ERROR"); }

        synchronized (LOCK) {
            // A foreground return, read, opt-out or user switch invalidates the in-flight response.
            if (request != watch || appVisible) return;
            long remaining = watch.deadline - SystemClock.elapsedRealtime();
            if (remaining <= 0) {
                progress(context, watch, "EXPIRED");
                cancelPending();
            } else if (result == null) {
                schedule(context, watch, Math.min(2500, remaining));
            } else {
                cancelPending();
                if (result.turn != null) {
                    deadlines.put(watch.key(), 0L);
                    deliver(context, result);
                }
            }
        }
    }

    private static void deliver(Context context, Result result) {
        try {
            delivery = ReminderScheduler.showAiResult(context, result.turn, result.state) ? "POSTED" : "NOT_ALLOWED";
        } catch (RuntimeException ignored) {
            delivery = "OS_DELIVERY_ERROR";
        }
        debug(context, "delivery=" + delivery);
    }

    private static Result readStatus(Context context, Watch watch) throws IOException {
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
            if (request != watch || appVisible) return new Result(null, null);
            activeConnection = connection;
        }
        try {
            int status = connection.getResponseCode();
            synchronized (LOCK) { if (request == watch) httpStatus = status; }
            if (status == 401 || status == 403 || status == 404) {
                progress(context, watch, "ACCESS_ENDED");
                return new Result(null, null);
            }
            if (status != 200) {
                progress(context, watch, "HTTP_RETRY");
                return null;
            }
            String contentType = connection.getContentType();
            if (contentType != null && !contentType.startsWith("application/json")) {
                progress(context, watch, "UNEXPECTED_CONTENT_TYPE");
                return null;
            }
            long limit = Math.min(watch.deadline, SystemClock.elapsedRealtime() + 6000);
            var body = new BoundedResponse(connection.getInputStream(), limit);
            try (var json = new JsonReader(new InputStreamReader(body, StandardCharsets.UTF_8))) {
                return findResult(context, json, watch);
            }
        } finally {
            connection.disconnect();
            synchronized (LOCK) {
                if (activeConnection == connection) activeConnection = null;
            }
        }
    }

    private static Result findResult(Context context, JsonReader json, Watch watch) throws IOException {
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
            progress(context, watch, "SESSION_MISMATCH");
            return null;
        }
        if (watch.turn.startsWith("automation-") && hasLongPlan && !automationRunning && !activeTurn) selected = last;
        if (selected == null) {
            progress(context, watch, watch.turn.startsWith("automation-") ? "AUTOMATION_WAIT" : "TURN_NOT_FOUND");
            return null;
        }
        if (!terminal(selected.state)) {
            progress(context, watch, "QUEUED".equals(selected.state) || "RUNNING".equals(selected.state) ? selected.state : "UNRECOGNIZED_STATE");
            return null;
        }
        progress(context, watch, selected.state);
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
