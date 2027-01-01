package com.faravani.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.webkit.WebViewAssetLoader;

import java.security.Key;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

public class MainActivity extends Activity {
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private static final String PREFS = "faravani_secure_auth";
    private static final String TOKEN_KEY = "encrypted_token";
    private static final String IV_KEY = "token_iv";
    private static final String KEY_ALIAS = "faravani_auth_aes_key";

    private SharedPreferences authPrefs;

    private SecretKey getOrCreateSecretKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);

        Key existing = keyStore.getKey(KEY_ALIAS, null);
        if (existing instanceof SecretKey) {
            return (SecretKey) existing;
        }

        KeyGenerator generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            "AndroidKeyStore"
        );

        generator.init(new KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build()
        );

        return generator.generateKey();
    }

    private void clearStoredToken() {
        authPrefs.edit()
            .remove(TOKEN_KEY)
            .remove(IV_KEY)
            .apply();
    }

    public class NativeAuthBridge {
        @JavascriptInterface
        public String getAuthToken() {
            try {
                String encrypted = authPrefs.getString(TOKEN_KEY, null);
                String encodedIv = authPrefs.getString(IV_KEY, null);

                if (encrypted == null || encodedIv == null) {
                    return "";
                }

                byte[] iv = Base64.decode(encodedIv, Base64.NO_WRAP);
                byte[] ciphertext = Base64.decode(encrypted, Base64.NO_WRAP);

                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(
                    Cipher.DECRYPT_MODE,
                    getOrCreateSecretKey(),
                    new GCMParameterSpec(128, iv)
                );

                byte[] plaintext = cipher.doFinal(ciphertext);
                return new String(plaintext, java.nio.charset.StandardCharsets.UTF_8);

            } catch (Exception e) {
                android.util.Log.e("FaravaniAuth", "Token decryption failed", e);
                clearStoredToken();
                return "";
            }
        }

        @JavascriptInterface
        public boolean saveAuthToken(String token) {
            try {
                if (token == null || token.isEmpty()) {
                    clearStoredToken();
                    return true;
                }

                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey());

                byte[] ciphertext = cipher.doFinal(
                    token.getBytes(java.nio.charset.StandardCharsets.UTF_8)
                );

                String encrypted = Base64.encodeToString(
                    ciphertext, Base64.NO_WRAP
                );
                String iv = Base64.encodeToString(
                    cipher.getIV(), Base64.NO_WRAP
                );

                return authPrefs.edit()
                    .putString(TOKEN_KEY, encrypted)
                    .putString(IV_KEY, iv)
                    .commit();

            } catch (Exception e) {
                android.util.Log.e("FaravaniAuth", "Token encryption failed", e);
                return false;
            }
        }

        @JavascriptInterface
        public void clearAuthToken() {
            clearStoredToken();
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        authPrefs = getSharedPreferences(PREFS, MODE_PRIVATE);

        getWindow().setStatusBarColor(android.graphics.Color.rgb(6, 75, 56));
        getWindow().setNavigationBarColor(android.graphics.Color.rgb(6, 75, 56));

        webView = new WebView(this);
        // Keep WebView on Android's hardware-accelerated rendering path for WebGL.
        webView.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null);
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        }
        setContentView(webView);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();

        webView.setWebViewClient(new android.webkit.WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(
                WebView view,
                android.webkit.WebResourceRequest request
            ) {
                if (!request.isForMainFrame()) return true;
                Uri uri = request.getUrl();
                return !"https".equals(uri.getScheme())
                    || !"appassets.androidplatform.net".equals(uri.getHost());
            }

            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(
                WebView view,
                android.webkit.WebResourceRequest request
            ) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public void onReceivedError(
                WebView view,
                android.webkit.WebResourceRequest request,
                android.webkit.WebResourceError error
            ) {
                super.onReceivedError(view, request, error);
                String url = request.getUrl().toString();
                if (url.contains("donyae-faravani-api.onrender.com")) {
                    String message = "NETWORK code=" + error.getErrorCode()
                        + " description=" + error.getDescription();
                    android.util.Log.e("FaravaniNetwork", url + " " + message);
                    reportNetworkError(view, message);
                }
            }

            @Override
            public void onReceivedHttpError(
                WebView view,
                android.webkit.WebResourceRequest request,
                android.webkit.WebResourceResponse response
            ) {
                super.onReceivedHttpError(view, request, response);
                String url = request.getUrl().toString();
                if (url.contains("donyae-faravani-api.onrender.com")) {
                    String message = "HTTP status=" + response.getStatusCode()
                        + " reason=" + response.getReasonPhrase();
                    android.util.Log.e("FaravaniNetwork", url + " " + message);
                    reportNetworkError(view, message);
                }
            }

            @Override
            public void onReceivedSslError(
                WebView view,
                android.webkit.SslErrorHandler handler,
                android.net.http.SslError error
            ) {
                String message = "SSL error: " + error.toString();
                android.util.Log.e("FaravaniNetwork", message);
                reportNetworkError(view, message);
                handler.cancel();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                android.util.Log.e(
                    "FaravaniConsole",
                    message.message() + " line=" + message.lineNumber()
                        + " source=" + message.sourceId()
                );
                return true;
            }

            @Override
            public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> callback,
                FileChooserParams params
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }

                filePathCallback = callback;

                try {
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.addJavascriptInterface(new NativeAuthBridge(), "NativeAuth");

        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }

    private void reportNetworkError(WebView view, String message) {
        String safeMessage = org.json.JSONObject.quote(message);
        view.post(() -> view.evaluateJavascript(
            "window.__nativeNetError = " + safeMessage + ";",
            null
        ));
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == FILE_CHOOSER_REQUEST && filePathCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }

        if (webView != null) {
            webView.destroy();
        }

        super.onDestroy();
    }
}
