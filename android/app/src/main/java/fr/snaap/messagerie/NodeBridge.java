// NodeBridge — démarre le serveur Node.js embarqué (nodejs-mobile).
//
// CORRECTIF IMPORTANT : les symboles JNI (nativeInit, nativeStartNode) sont
// compilés dans libsnaap_node.so, alors que Node lui-même est dans libnode.so.
// Charger « node » directement levait UnsatisfiedLinkError et fermait
// l'application au démarrage. On charge donc d'abord notre passerelle, qui
// dépend de libnode.so (chargée automatiquement par le système).
package fr.snaap.messagerie;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

final class NodeBridge {

    private static final String TAG = "SnaapNode";
    private static final int SERVER_PORT = 4173;
    private static final String VERSION_TAG = "1.5.3";

    private static boolean loaded = false;
    private static String loadError = null;

    // Toutes les erreurs natives sont capturées : l'application affiche un
    // diagnostic au lieu de se fermer sans explication.
    static {
        try {
            System.loadLibrary("snaap_node");
            nativeInit();
            loaded = true;
        } catch (Throwable t) {
            loadError = t.getClass().getSimpleName() + " : " + t.getMessage();
            Log.e(TAG, "Chargement de la passerelle impossible", t);
        }
    }

    private static native void nativeInit();

    private static native int nativeStartNode(String[] argv);

    private static volatile boolean running = false;
    private static String lastError = null;

    private NodeBridge() {}

    static String loadError() {
        return loadError;
    }

    static String lastError() {
        return lastError;
    }

    static boolean isLoaded() {
        return loaded;
    }

    static int serverPort() {
        return SERVER_PORT;
    }

    static boolean isRunning() {
        return running;
    }

    // ------------------------------------------------------------------
    // Ressources embarquées (serveur + interface)
    // ------------------------------------------------------------------
    static File extractAssets(Context context) throws IOException {
        File root = new File(context.getFilesDir(), "snaap");
        File stamp = new File(root, ".version");
        if (stamp.exists() && VERSION_TAG.equals(readText(stamp))) {
            return root;
        }
        deleteRecursive(root);
        root.mkdirs();
        copyAssetTree(context, "", root);
        writeText(stamp, VERSION_TAG);
        return root;
    }

    private static void copyAssetTree(Context context, String assetPath, File dest) throws IOException {
        String prefix = assetPath.isEmpty() ? "" : assetPath + "/";
        String[] names;
        try {
            names = context.getAssets().list(assetPath);
        } catch (IOException e) {
            names = null;
        }
        if (names == null || names.length == 0) {
            try (InputStream in = context.getAssets().open(assetPath)) {
                try (FileOutputStream out = new FileOutputStream(dest)) {
                    copy(in, out);
                }
            }
            return;
        }
        if (!dest.exists() && !dest.mkdirs()) {
            throw new IOException("dossier impossible à créer : " + dest);
        }
        for (String name : names) {
            copyAssetTree(context, prefix + name, new File(dest, name));
        }
    }

    private static void copy(InputStream in, FileOutputStream out) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        int read;
        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
    }

    private static String readText(File file) {
        try {
            byte[] data = new byte[(int) file.length()];
            try (InputStream in = new java.io.FileInputStream(file)) {
                int offset = 0;
                while (offset < data.length) {
                    int n = in.read(data, offset, data.length - offset);
                    if (n <= 0) break;
                    offset += n;
                }
            }
            return new String(data, "UTF-8");
        } catch (IOException e) {
            return "";
        }
    }

    private static void writeText(File file, String text) {
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(text.getBytes("UTF-8"));
        } catch (IOException e) {
            Log.w(TAG, "impossible d'écrire " + file, e);
        }
    }

    static void deleteRecursive(File file) {
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) deleteRecursive(child);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    // ------------------------------------------------------------------
    // Démarrage
    // ------------------------------------------------------------------
    static synchronized void start(final Context context, final Listener listener) {
        final Handler main = new Handler(Looper.getMainLooper());

        if (!loaded) {
            main.post(() -> listener.onError("Bibliothèque native indisponible — " + loadError));
            return;
        }
        if (running) {
            main.post(() -> listener.onReady(SERVER_PORT, null));
            return;
        }

        Thread thread = new Thread(() -> {
            try {
                File root = extractAssets(context);
                File entry = new File(root, "server-mobile.js");
                if (!entry.exists()) {
                    throw new IOException("server-mobile.js absent de l'APK");
                }
                Log.i(TAG, "Serveur : " + entry.getAbsolutePath());
                List<String> argv = new ArrayList<>();
                argv.add("node");
                argv.add(entry.getAbsolutePath());
                running = true;
                lastError = null;
                final int code = nativeStartNode(argv.toArray(new String[0]));
                running = false;
                if (code != 0) {
                    lastError = "Le serveur s'est arrêté (code " + code + ").";
                    main.post(() -> listener.onError(lastError));
                }
            } catch (Throwable t) {
                running = false;
                lastError = t.getClass().getSimpleName() + " : " + t.getMessage();
                Log.e(TAG, "démarrage impossible", t);
                main.post(() -> listener.onError(lastError));
            }
        }, "snaap-node");
        thread.setDaemon(true);
        thread.start();

        // Node met ~1 s à ouvrir son port : on informe l'interface, qui attend
        // le serveur en affichant un écran de démarrage (jamais de fermeture).
        main.postDelayed(() -> {
            if (running) listener.onReady(SERVER_PORT, null);
        }, 1500);
    }

    interface Listener {
        void onReady(int port, String ignored);

        void onError(String message);
    }
}
