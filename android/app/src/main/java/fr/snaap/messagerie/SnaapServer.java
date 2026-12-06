// SnaapServer — service d'arrière-plan qui garde le serveur Snaap vivant.
//
// Sans ce service, Android peut tuer le processus pendant que l'utilisateur
// change d'application, et les snaps éphémères ne seraient plus détruits à
// l'échéance. Avec un service au premier plan (notification discrète), la
// promesse « le serveur détruit le snap même si l'app est fermée » tient.
package fr.snaap.messagerie;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;

public class SnaapServer extends Service {

    private static final String CHANNEL_ID = "snaap-serveur";
    private static final int NOTIFICATION_ID = 4173;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel(this);
        startForeground(NOTIFICATION_ID, buildNotification(this, "Snaap est actif — tes snaps s'effacent même app fermée."));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NodeBridge.start(this, new NodeBridge.Listener() {
            @Override
            public void onReady(int port, String ignored) {
                // rien à faire : la WebView se connecte au port
            }

            @Override
            public void onError(String message) {
                android.util.Log.e("SnaapServer", message);
            }
        });
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // L'utilisateur a balayé l'application : on garde le service pour que
        // les snaps en cours soient détruits à l'échéance, puis on s'arrête.
        super.onTaskRemoved(rootIntent);
    }

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Snaap en arrière-plan",
                NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Maintient le serveur local pour que les snaps expirent à l'heure.");
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    static Notification buildNotification(Context context, String text) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pending = PendingIntent.getActivity(context, 0, intent, flags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL_ID)
                : new Notification.Builder(context);
        return builder
                .setContentTitle("Snaap")
                .setContentText(text)
                .setSmallIcon(R.drawable.ic_stat_snaap)
                .setOngoing(true)
                .setContentIntent(pending)
                .setPriority(Notification.PRIORITY_LOW)
                .build();
    }

    static void start(Context context) {
        Intent intent = new Intent(context, SnaapServer.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }
}
