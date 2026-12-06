// NodeBridge — démarre et arrête le serveur Node.js embarqué.
//
// nodejs-mobile ne fournit que la bibliothèque native libnode.so : ce fichier
// la pilote directement, sans dépendance tierce. Le serveur Node démarre sur
// un thread dédié et reste vivant tant que l'application tourne.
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
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

final class NodeBridge {

    private static final String TAG = "SnaapNode";
    private static final int SERVER_PORT = 4173;

    static {
        System.loadLibrary("node");
        nativeInit();
    }

    private static native void nativeInit();

    // Lance node avec argc/argv et attend son code de sortie.
    // Le thread est dédié : le serveur HTTP ne rend jamais la main.
    private static native int nativeStartNode(String[] argv);

    private static Thread nodeThread;
    private static volatile boolean running = false;

    private NodeBridge() {}

    /** Copie les ressources embarquées (serveur + interface) dans un dossier privé. */
    static File extractAssets(Context context) throws IOException {
        File root = new File(context.getFilesDir(), "snaap");
        File stamp = new File(root, ".version");
        String version = "1.5.2";
        if (stamp.exists() && version.equals(readText(stamp))) {
            return root;
        }
        deleteRecursive(root);
        root.mkdirs();
        copyAssetTree(context, "", root);
        writeText(stamp, version);
        return root;
    }

    private static void copyAssetTree(Context context, String assetPath, File destDir) throws IOException {
        String prefix = assetPath.isEmpty() ? "" : assetPath + "/";
        String[] names;
        try {
            names = context.getAssets().list(assetPath);
        } catch (IOException e) {
            names = null;
        }
        if (names == null || names.length == 0) {
            // Fichier simple
            try (InputStream in = context.getAssets().open(assetPath)) {
                File out = destDir;
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    copy(in, fos);
                }
            }
            return;
        }
        if (!destDir.exists()) destDir.mkdirs();
        for (String name : names) {
            File child = new File(destDir, name);
            copyAssetTree(context, prefix + name, child);
        }
    }

    private static void copy(InputStream in, FileOutputStream out) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        int read;
        while ((read = in.read(buffer)) != -1) {
            out.write(buffer, 0, read);
        }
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

    static int serverPort() {
        return SERVER_PORT;
    }

    static boolean isRunning() {
        return running;
    }

    /** Démarre Node (une seule fois). Le callback arrive sur le thread principal. */
    static synchronized void start(final Context context, final Listener listener) {
        final Handler main = new Handler(Looper.getMainLooper());
        if (running) {
            main.post(() -> listener.onReady(SERVER_PORT, null));
            return;
        }
        nodeThread = new Thread(() -> {
            try {
                File root = extractAssets(context);
                File dataDir = new File(context.getFilesDir(), "donnees");
                if (!dataDir.exists()) dataDir.mkdirs();

                List<String> argv = new ArrayList<>();
                argv.add("node");
                argv.add(new File(root, "server-mobile.js").getAbsolutePath());

                running = true;
                final int code = nativeStartNode(argv.toArray(new String[0]));
                running = false;
                main.post(() -> {
                    if (code != 0) listener.onError("Le serveur s'est arrêté (code " + code + ").");
                });
            } catch (Throwable t) {
                running = false;
                Log.e(TAG, "démarrage impossible", t);
                final String message = t.getClass().getSimpleName() + " : " + t.getMessage();
                main.post(() -> listener.onError(message));
            }
        }, "snaap-node");
        nodeThread.setDaemon(true);
        nodeThread.start();

        // Attente courte : le port doit répondre avant d'afficher l'interface.
        main.postDelayed(() -> {
            if (running) listener.onReady(SERVER_PORT, null);
        }, 1200);
    }

    interface Listener {
        void onReady(int port, String ignored);

        void onError(String message);
    }
}
