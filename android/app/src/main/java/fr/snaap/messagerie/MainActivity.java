// MainActivity — écran de Snaap sur Android.
//
// Snaap n'est pas réécrit pour Android : la même interface web que sur Windows
// tourne dans une WebView, servie par le même serveur Node embarqué.
//
// Principe de robustesse : cette activité ne doit JAMAIS se fermer sur une
// erreur. Tout est capturé et affiché dans un écran de diagnostic lisible
// (le serveur, les bibliothèques natives, la WebView).
package fr.snaap.messagerie;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {

    private static final int REQUEST_PERMISSIONS = 41;
    // La notification du service peut demander l'écran de diagnostic : c'est
    // le seul moyen d'obtenir un rapport même quand l'application démarre.
    static final String EXTRA_DIAGNOSTIC = "fr.snaap.messagerie.DIAGNOSTIC";
    private static final String TAG = "Snaap";
    private static final String START_URL = "http://127.0.0.1:" + NodeBridge.serverPort() + "/";

    private FrameLayout root;
    private WebView web;
    private ScrollView errorScreen;
    private TextView errorText;
    private boolean pageLoaded = false;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final StringBuilder log = new StringBuilder();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        boolean wantDiagnostic = getIntent() != null
                && getIntent().getBooleanExtra(EXTRA_DIAGNOSTIC, false);

        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0B0E14"));
        setContentView(root);

        // Tout est protégé : une exception ici afficherait un écran vide.
        try {
            createErrorScreen();
            web = new WebView(this);
            web.setBackgroundColor(Color.parseColor("#0B0E14"));
            root.addView(web, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            configureWebView();
            askPermissions();
            startServer();
            if (wantDiagnostic) {
                // Rapport volontaire : l'écran s'affiche par-dessus l'interface.
                main.postDelayed(() -> showError("Rapport de diagnostic demandé", null), 1200);
            }
        } catch (Throwable t) {
            showError("Démarrage impossible", t);
        }
    }

    private void note(String line) {
        String stamp = new SimpleDateFormat("HH:mm:ss", Locale.FRANCE).format(new Date());
        log.append(stamp).append("  ").append(line).append('\n');
        Log.i(TAG, line);
    }

    // ------------------------------------------------------------------
    // Écran de diagnostic : jamais de fermeture silencieuse
    // ------------------------------------------------------------------
    private void createErrorScreen() {
        errorScreen = new ScrollView(this);
        errorScreen.setBackgroundColor(Color.parseColor("#0B0E14"));
        errorScreen.setVisibility(View.GONE);
        errorScreen.setFillViewport(true);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(22), dp(40), dp(22), dp(24));
        errorScreen.addView(box);

        TextView title = new TextView(this);
        title.setText("🛠️ Snaap n'a pas pu démarrer");
        title.setTextColor(Color.parseColor("#FFFC00"));
        title.setTextSize(21f);
        box.addView(title);

        TextView intro = new TextView(this);
        intro.setText("Copie ce rapport et envoie-le : il contient la cause exacte. "
                + "L'application reste ouverte pour te permettre de le lire.");
        intro.setTextColor(Color.parseColor("#C9D1E0"));
        intro.setTextSize(14f);
        intro.setPadding(0, dp(10), 0, dp(14));
        box.addView(intro);

        errorText = new TextView(this);
        errorText.setTextColor(Color.parseColor("#E6EDF7"));
        errorText.setTextSize(12f);
        errorText.setTypeface(android.graphics.Typeface.MONOSPACE);
        errorText.setTextIsSelectable(true);
        box.addView(errorText);

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        buttons.setPadding(0, dp(18), 0, 0);

        Button copy = new Button(this);
        copy.setText("Copier le rapport");
        copy.setOnClickListener(v -> {
            ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (clipboard != null) clipboard.setPrimaryClip(ClipData.newPlainText("Snaap", errorText.getText()));
            copy.setText("Copié ✓");
        });
        buttons.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        Button retry = new Button(this);
        retry.setText("Réessayer");
        retry.setOnClickListener(v -> {
            errorScreen.setVisibility(View.GONE);
            recreate();
        });
        buttons.addView(retry, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        Button settings = new Button(this);
        settings.setText("Autorisations");
        settings.setOnClickListener(v -> {
            try {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getPackageName(), null));
                startActivity(intent);
            } catch (ActivityNotFoundException e) {
                note("paramètres inaccessibles : " + e);
            }
        });
        buttons.addView(settings, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        box.addView(buttons);
        root.addView(errorScreen, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void showError(String headline, Throwable error) {
        note(headline + (error == null ? "" : " : " + error));
        if (error != null) Log.e(TAG, headline, error);
        main.post(() -> {
            if (errorScreen == null) return;
            StringBuilder report = new StringBuilder();
            report.append(headline).append("\n\n");
            if (error != null) {
                report.append(error.getClass().getName()).append("\n");
                report.append(String.valueOf(error.getMessage())).append("\n\n");
            }
            report.append("--- Appareil ---\n");
            report.append("Android ").append(Build.VERSION.RELEASE)
                    .append(" (API ").append(Build.VERSION.SDK_INT).append(")\n");
            report.append(Build.MANUFACTURER).append(' ').append(Build.MODEL).append('\n');
            report.append("ABI : ").append(String.join(", ", Build.SUPPORTED_ABIS)).append("\n\n");
            report.append("--- Journal Snaap ---\n");
            report.append(log);
            report.append("\nAstuce : « Réessayer » relance le serveur sans réinstaller.\n");
            errorText.setText(report);
            errorScreen.setVisibility(View.VISIBLE);
            if (web != null) web.setVisibility(View.GONE);
        });
    }

    private int dp(int value) {
        return Math.round(getResources().getDisplayMetrics().density * value);
    }

    // ------------------------------------------------------------------
    // Permissions
    // ------------------------------------------------------------------
    private void askPermissions() {
        try {
            List<String> needed = new ArrayList<>();
            if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.CAMERA);
            }
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS);
            }
            if (!needed.isEmpty()) {
                requestPermissions(needed.toArray(new String[0]), REQUEST_PERMISSIONS);
            }
        } catch (Throwable t) {
            note("permissions : " + t);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQUEST_PERMISSIONS) {
            note("permissions accordées : " + grantedCount(results) + "/" + results.length);
        }
    }

    private int grantedCount(int[] results) {
        int n = 0;
        for (int r : results) if (r == PackageManager.PERMISSION_GRANTED) n++;
        return n;
    }

    // ------------------------------------------------------------------
    // Serveur Node embarqué
    // ------------------------------------------------------------------
    private void startServer() {
        if (!NodeBridge.isLoaded()) {
            showError("Bibliothèque native non chargée", new RuntimeException(NodeBridge.loadError()));
            return;
        }
        note("chargement de la bibliothèque native : OK");

        // 1) Node d'abord : c'est lui qui sert l'interface. Si le service de
        //    premier plan est refusé par la ROM, l'application marche quand même.
        NodeBridge.start(this, new NodeBridge.Listener() {
            @Override
            public void onReady(int port, String ignored) {
                note("serveur Node prêt sur le port " + port);
                waitForServer(1);
            }

            @Override
            public void onError(String message) {
                showError("Le serveur Snaap n'a pas démarré", new RuntimeException(message));
            }
        });

        // 2) Le service d'arrière-plan ensuite, purement optionnel.
        try {
            boolean serviceUp = SnaapServer.start(this);
            note("service d'arrière-plan : " + (serviceUp ? "demandé" : "indisponible"));
        } catch (Throwable t) {
            note("service d'arrière-plan indisponible : " + t);
        }
    }

    // On attend réellement que le serveur réponde avant d'afficher l'interface :
    // première visite = copie des ~600 Ko d'interface, ce qui prend un instant.
    private void waitForServer(final int attempt) {
        main.postDelayed(() -> {
            new Thread(() -> {
                boolean ok = false;
                java.net.HttpURLConnection connection = null;
                try {
                    connection = (java.net.HttpURLConnection) new java.net.URL(START_URL + "api/status").openConnection();
                    connection.setConnectTimeout(1500);
                    connection.setReadTimeout(1500);
                    ok = connection.getResponseCode() == 200;
                } catch (Throwable t) {
                    Log.i(TAG, "attente serveur (" + attempt + ") : " + t.getMessage());
                } finally {
                    if (connection != null) connection.disconnect();
                }
                final boolean ready = ok;
                main.post(() -> {
                    if (ready) {
                        note("serveur joignable : ouverture de l'interface");
                        loadInterface();
                    } else if (attempt < 40) {
                        waitForServer(attempt + 1);
                    } else {
                        showError("Le serveur ne répond pas après 40 s",
                                new RuntimeException("http://127.0.0.1:" + NodeBridge.serverPort()
                                        + " injoignable. Dernière erreur : " + NodeBridge.lastError()));
                    }
                });
            }, "snaap-probe").start();
        }, 400);
    }

    private void loadInterface() {
        try {
            web.loadUrl(START_URL);
        } catch (Throwable t) {
            showError("Impossible d'ouvrir l'interface", t);
        }
    }

    // ------------------------------------------------------------------
    // WebView
    // ------------------------------------------------------------------
    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setGeolocationEnabled(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " SnaapAndroid/1.5.3");

        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new NativeBridge(), "SnaapNative");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost() == null ? "" : uri.getHost();
                if (host.equals("127.0.0.1") || host.equals("localhost")) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Throwable t) {
                    note("lien externe impossible : " + t);
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageLoaded = true;
                view.evaluateJavascript(
                        "document.body.classList.add('is-native');", null);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                boolean mainFrame = request != null && request.isForMainFrame();
                note("erreur WebView" + (mainFrame ? " (page principale)" : "") + " : " + error.getDescription());
                if (mainFrame && !pageLoaded) {
                    showError("L'interface n'a pas pu se charger", new RuntimeException(String.valueOf(error.getDescription())));
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> request.grant(request.getResources()));
                } else {
                    runOnUiThread(request::deny);
                }
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                boolean granted = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
                callback.invoke(origin, granted, false);
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.d("SnaapWeb", message.message() + " @" + message.lineNumber());
                return true;
            }
        });
    }

    private class NativeBridge {
        @android.webkit.JavascriptInterface
        public String platform() {
            return "android";
        }

        @android.webkit.JavascriptInterface
        public String log(String message) {
            note("web : " + message);
            return "ok";
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && intent.getBooleanExtra(EXTRA_DIAGNOSTIC, false)) {
            showError("Rapport de diagnostic demandé", null);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (errorScreen != null && errorScreen.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript(
                "(function(){ if (window.SnaapNativeBack && window.SnaapNativeBack()) return '1'; return '0'; })()",
                value -> {
                    if (!"\"1\"".equals(value) && !"1".equals(value)) {
                        try {
                            finish();
                        } catch (Throwable ignored) {
                            // jamais de crash ici
                        }
                    }
                });
    }
}
