package io.github.miguelcasalg.docspesca;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;

/** Alarmas locales para avisar de caducidades (sin servidor). */
final class Reminders {
    static final String CHANNEL = "caducidades";
    private static final String PREFS = "reminders";
    private static final int HOUR = 10; // hora del aviso

    private Reminders() { }

    static void save(Context ctx, String json) {
        prefs(ctx).edit().putString("json", json).apply();
    }

    static void scheduleAll(Context ctx) {
        SharedPreferences p = prefs(ctx);
        AlarmManager am = ctx.getSystemService(AlarmManager.class);
        if (am == null) return;

        // Cancela las alarmas anteriores
        for (String code : p.getStringSet("codes", new HashSet<>())) {
            am.cancel(pending(ctx, Integer.parseInt(code), null, null));
        }

        Set<String> codes = new HashSet<>();
        long now = System.currentTimeMillis();
        try {
            JSONArray arr = new JSONArray(p.getString("json", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                long when = atHour(o.getString("at"));
                if (when <= now) continue;
                int code = o.getString("key").hashCode();
                am.set(AlarmManager.RTC_WAKEUP, when, pending(ctx, code, o.getString("title"), o.optString("text")));
                codes.add(String.valueOf(code));
            }
        } catch (Exception ignored) {
            // JSON inválido: no se programa nada
        }
        p.edit().putStringSet("codes", codes).apply();
    }

    static void ensureChannel(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, ctx.getString(R.string.channel_name),
                NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription(ctx.getString(R.string.channel_desc));
        nm.createNotificationChannel(ch);
    }

    private static PendingIntent pending(Context ctx, int code, String title, String text) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        if (title != null) {
            i.putExtra("title", title);
            i.putExtra("text", text);
            i.putExtra("id", code);
        }
        return PendingIntent.getBroadcast(ctx, code, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static long atHour(String iso) {
        String[] parts = iso.split("-");
        Calendar c = Calendar.getInstance();
        c.set(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]) - 1, Integer.parseInt(parts[2]), HOUR, 0, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
