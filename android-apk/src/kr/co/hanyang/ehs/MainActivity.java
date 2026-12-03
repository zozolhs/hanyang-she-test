package kr.co.hanyang.ehs;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Message;
import android.view.View;
import android.view.Gravity;
import android.webkit.*;
import android.widget.*;
import java.net.URI;
import java.util.ArrayList;

public final class MainActivity extends Activity {
    private static final String HOME = "https://zozolhs.github.io/hanyang-she-test/index.html";
    private static final String HOST = "zozolhs.github.io";
    private static final String BASE = "/hanyang-she-test/";
    private final ArrayList<WebView> pages = new ArrayList<>();
    private FrameLayout root;
    private ProgressBar progress;
    private LinearLayout errorPanel;
    private String retryUrl = HOME;

    private static boolean trusted(String url) {
        try {
            URI u = new URI(url);
            String path = u.getPath();
            if (!"https".equalsIgnoreCase(u.getScheme()) || !HOST.equalsIgnoreCase(u.getHost())
                || u.getRawUserInfo() != null || (u.getPort() != -1 && u.getPort() != 443)
                || path == null || path.contains("\\") || path.contains("%")) return false;
            String clean = new URI(null, null, path, null).normalize().getPath();
            return clean.startsWith(BASE) && clean.equals(path);
        } catch (Exception e) { return false; }
    }
    private WebView active() { return pages.isEmpty() ? null : pages.get(pages.size()-1); }
    private void note(String s) { Toast.makeText(this,s,Toast.LENGTH_SHORT).show(); }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(0xff16286e);
        getWindow().setNavigationBarColor(0xff16286e);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        setContentView(root);
        addPage();
        progress = new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(-1,dp(3),Gravity.TOP);
        root.addView(progress,pp);
        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(Gravity.CENTER);
        errorPanel.setPadding(dp(24),dp(24),dp(24),dp(24));
        errorPanel.setBackgroundColor(Color.WHITE);
        TextView title = new TextView(this);
        title.setText("한양EHS\n서버에 연결할 수 없습니다.");
        title.setTextSize(20); title.setGravity(Gravity.CENTER); title.setTextColor(0xff16286e);
        errorPanel.addView(title);
        TextView message = new TextView(this);
        message.setText("인터넷 연결을 확인한 후 다시 접속해 주세요.");
        message.setGravity(Gravity.CENTER); message.setPadding(0,dp(12),0,dp(16));
        errorPanel.addView(message);
        Button retry = new Button(this); retry.setText("다시 접속");
        retry.setOnClickListener(v -> { if(active()!=null) { errorPanel.setVisibility(View.GONE); active().loadUrl(retryUrl); } });
        errorPanel.addView(retry);
        root.addView(errorPanel,new FrameLayout.LayoutParams(-1,-1));
        errorPanel.setVisibility(View.GONE);
        active().loadUrl(HOME);
    }

    private int dp(int n) { return Math.round(n*getResources().getDisplayMetrics().density); }
    private void error(WebView w,String url) {
        if(w!=active() || errorPanel==null) return;
        retryUrl=trusted(url)?url:HOME;
        errorPanel.setVisibility(View.VISIBLE); progress.setVisibility(View.GONE);
    }
    private WebView addPage() {
        WebView previous=active();
        if(previous!=null) previous.setVisibility(View.GONE);
        WebView w = new WebView(this);
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings s=w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSafeBrowsingEnabled(true);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(w,false);
        w.setDownloadListener((url,ua,disposition,mime,len)->note("모바일 앱에서는 파일 다운로드가 제한됩니다."));
        w.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if(!r.isForMainFrame()) return false;
                if(trusted(r.getUrl().toString())) return false;
                note("허용된 한양EHS 업무 주소만 열 수 있습니다."); return true;
            }
            @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon) {
                if(!trusted(url) && !"about:blank".equals(url)) { v.stopLoading(); error(v,HOME); return; }
                if(v==active() && progress!=null && errorPanel!=null) {
                    errorPanel.setVisibility(View.GONE); progress.setVisibility(View.VISIBLE);
                }
            }
            @Override public void onReceivedSslError(WebView v,SslErrorHandler h,SslError e) {
                h.cancel();
                if(e.getUrl().equals(v.getUrl())) error(v,e.getUrl());
            }
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e) {
                if(r.isForMainFrame()) error(v,r.getUrl().toString());
            }
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse e) {
                if(r.isForMainFrame() && e.getStatusCode()>=400) error(v,r.getUrl().toString());
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                recreate(); return true;
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v,int p) {
                if(v==active() && progress!=null) {
                    progress.setProgress(p);
                    progress.setVisibility(p>=100 || errorPanel.getVisibility()==View.VISIBLE ? View.GONE : View.VISIBLE);
                }
            }
            @Override public boolean onCreateWindow(WebView v,boolean dialog,boolean userGesture,Message result) {
                if(!userGesture || v!=active() || pages.size()>=5) return false;
                WebView child=addPage();
                ((WebView.WebViewTransport)result.obj).setWebView(child);
                result.sendToTarget(); return true;
            }
            @Override public void onCloseWindow(WebView v) { if(v==active() && pages.size()>1) closePage(); }
            @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback cb) { cb.invoke(origin,false,false); }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<android.net.Uri[]> callback,FileChooserParams params) {
                callback.onReceiveValue(null); note("모바일 앱은 조회 중심으로 운영됩니다."); return true;
            }
        });
        pages.add(w);
        root.addView(w,0,new FrameLayout.LayoutParams(-1,-1));
        return w;
    }
    private void closePage() {
        WebView v=pages.remove(pages.size()-1);
        root.removeView(v); v.stopLoading(); v.destroy();
        active().setVisibility(View.VISIBLE);
        errorPanel.setVisibility(View.GONE); progress.setVisibility(View.GONE);
    }
    @Override public void onBackPressed() {
        WebView v=active();
        if(v==null) { super.onBackPressed(); return; }
        if(errorPanel.getVisibility()==View.VISIBLE) errorPanel.setVisibility(View.GONE);
        if(v.canGoBack()) { v.goBack(); return; }
        if(pages.size()>1) { closePage(); return; }
        new AlertDialog.Builder(this).setMessage("한양EHS 앱을 종료하시겠습니까?")
            .setNegativeButton("취소",null).setPositiveButton("종료",(d,i)->finish()).show();
    }
    @Override protected void onPause() { super.onPause(); if(active()!=null) active().onPause(); }
    @Override protected void onResume() { super.onResume(); if(active()!=null) active().onResume(); }
    @Override protected void onDestroy() {
        for(WebView v:pages) { root.removeView(v); v.stopLoading(); v.destroy(); }
        pages.clear(); super.onDestroy();
    }
}
