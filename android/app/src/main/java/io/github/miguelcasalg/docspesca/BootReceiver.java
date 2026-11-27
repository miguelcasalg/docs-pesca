package io.github.miguelcasalg.docspesca;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Las alarmas se pierden al reiniciar el móvil: se vuelven a programar. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) Reminders.scheduleAll(ctx);
    }
}
