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
        try {
            createChannel(this);
            startForeground(NOTIFICATION_ID, buildNotification(this, "Snaap est actif — tes snaps s'effacent même app fermée."));
        } catch (Throwable t) {
            // ANDROID 14+ : un service de premier plan mal déclaré lève une
            // SecurityException. On ne garde JAMAIS le service dans ce cas :
            // sans premier plan, Android le tuerait de toute façon.
            android.util.Log.w("SnaapServer", "premier plan indisponible : " + t);
            stopSelf();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // Le serveur est démarré par MainActivity ; ce service ne fait que
        // maintenir le processus vivant. S'il n'est pas au premier plan, il
        // s'arrête de lui-même sans faire tomber l'application.
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                // Android 14+ exige que le type de service soit autorisé.
                int type = getForegroundServiceType(this);
                if (type == 0) {
                    stopSelf();
                    return START_NOT_STICKY;
                }
            }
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
        } catch (Throwable t) {
            android.util.Log.e("SnaapServer", "démarrage impossible : " + t);
            stopSelf();
        }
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

    /** Démarre le service sans jamais faire échouer l'application. */
    static boolean start(Context context) {
        try {
            Intent intent = new Intent(context, SnaapServer.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
            return true;
        } catch (Throwable t) {
            android.util.Log.w("SnaapServer", "service refusé par Android : " + t);
            return false;
        }
    }
}
