package com.faravani.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.webkit.WebViewAssetLoader;

public class MainActivity extends Activity {
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private static final int FILE_CHOOSER_REQUEST = 1001;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(android.graphics.Color.rgb(6, 75, 56));
        getWindow().setNavigationBarColor(android.graphics.Color.rgb(6, 75, 56));

        webView = new WebView(this);
        setContentView(webView);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();

        webView.setWebViewClient(new android.webkit.WebViewClient() {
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
