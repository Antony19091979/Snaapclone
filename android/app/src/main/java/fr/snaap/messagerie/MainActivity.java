// MainActivity — l'écran de Snaap sur Android.
//
// Snaap n'est pas réécrit pour Android : la même interface web que sur Windows
// tourne dans une WebView, servie par le même serveur Node embarqué. Tout ce
// qui existe sur PC (Studio, carte, AR, reçus de lecture, purge des snaps)
// fonctionne donc à l'identique, sans deux bases de code à maintenir.
package fr.snaap.messagerie;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {

    private static final int REQUEST_PERMISSIONS = 41;

    private WebView web;
    private boolean serverUp = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Plein écran immersif : le contenu passe sous la barre d'état, comme
        // dans une vraie application mobile.
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
        }

        web = new WebView(this);
        setContentView(web);
        configureWebView();
        askPermissions();
        startServer();
    }

    // ------------------------------------------------------------------
    // Permissions runtime (Android 6+) : caméra et localisation.
    // ------------------------------------------------------------------
    private void askPermissions() {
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
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQUEST_PERMISSIONS) {
            // On recharge : la page doit savoir que la caméra est maintenant autorisée.
            if (serverUp) web.reload();
        }
    }

    // ------------------------------------------------------------------
    // Serveur Node embarqué
    // ------------------------------------------------------------------
    private void startServer() {
        snaapStatus("Démarrage du serveur…");
        SnaapServer.start(this);
        NodeBridge.start(this, new NodeBridge.Listener() {
            @Override
            public void onReady(int port, String ignored) {
                serverUp = true;
                runOnUiThread(() -> web.loadUrl("http://127.0.0.1:" + port + "/"));
            }

            @Override
            public void onError(final String message) {
                runOnUiThread(() -> snaapStatus("Serveur indisponible : " + message));
            }
        });
    }

    private void snaapStatus(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    // ------------------------------------------------------------------
    // WebView : caméra, géolocalisation, plein écran, retour Android
    // ------------------------------------------------------------------
    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setGeolocationEnabled(true);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " SnaapAndroid/1.5.1");

        web.setBackgroundColor(0xFF0B0E14);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new NativeBridge(), "SnaapNative");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost() == null ? "" : uri.getHost();
                if (host.equals("127.0.0.1") || host.equals("localhost")) return false;
                // Tout lien externe s'ouvre dans le navigateur du téléphone.
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // Signale au code web qu'il tourne dans l'application native.
                view.evaluateJavascript(
                        "document.body.classList.add('is-native');" +
                        "document.documentElement.style.setProperty('--native','1');", null);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                // Caméra/micro demandés par getUserMedia : on accorde si l'Android
                // a déjà donné la permission système, sinon on refuse proprement.
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> request.grant(request.getResources()));
                } else {
                    runOnUiThread(() -> request.deny());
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
                android.util.Log.d("SnaapWeb", message.message() + " @" + message.lineNumber());
                return true;
            }
        });
    }

    // Fonctions appelées depuis le JavaScript (window.SnaapNative).
    private class NativeBridge {
        @android.webkit.JavascriptInterface
        public String platform() {
            return "android";
        }

        @android.webkit.JavascriptInterface
        public void onBack(String ignored) {
            // Le bouton retour d'Android est traité dans onBackPressed.
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Le code web peut consommer le retour (fermeture d'un fil de discussion).
        web.evaluateJavascript(
                "(function(){ if (window.SnaapNativeBack && window.SnaapNativeBack()) return '1'; return '0'; })()",
                value -> {
                    if (!"\"1\"".equals(value) && !"'1'".equals(value) && !"1".equals(value)) {
                        finish();
                    }
                });
    }
}
