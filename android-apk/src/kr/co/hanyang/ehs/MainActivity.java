package kr.co.hanyang.ehs;

import android.app.Activity;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import java.io.OutputStream;
import org.json.JSONObject;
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
    private static final int PICK_FILE=710, SAVE_FILE=711, MAX_BYTES=16*1024*1024;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] pendingSave;
    private boolean downloading;
    private boolean rendererRestarting;
    private AlertDialog exitDialog;
    private static final String PORTAL_EXIT_CONFIRM = "EHS 플랫폼 메인 화면입니다. 사이트를 종료하고 이전 페이지로 이동하시겠습니까?";
    private final Handler handler=new Handler(Looper.getMainLooper());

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
        // Android window-level screen capture protection; covers all WebViews in this activity.
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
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
        s.setAllowContentAccess(true); // Only user-selected content URIs are passed to the page.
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
        w.setDownloadListener((url,ua,disposition,mime,len)->download(w,url,disposition,mime,len));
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
                pages.remove(v); root.removeView(v); v.destroy();
                if(!rendererRestarting) { rendererRestarting=true; handler.post(()->recreate()); }
                return true;
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView v,String url,String message,JsResult result) {
                // Only the existing portal exit prompt is native-handled. All other
                // confirmations retain the original WebView behavior.
                if(v==active() && trusted(url) && trusted(v.getUrl())
                    && isPortal(url) && isPortal(v.getUrl()) && PORTAL_EXIT_CONFIRM.equals(message)) {
                    showExitDialog(result);
                    return true;
                }
                return super.onJsConfirm(v,url,message,result);
            }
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
                if(view!=active() || !trusted(view.getUrl()) || downloading || pendingSave!=null) { callback.onReceiveValue(null); return true; }
                if(fileCallback!=null) fileCallback.onReceiveValue(null);
                fileCallback=callback;
                try { startActivityForResult(params.createIntent(),PICK_FILE); }
                catch(ActivityNotFoundException ex) { fileCallback=null; callback.onReceiveValue(null); note("파일 선택기를 열 수 없습니다."); }
                return true;
            }
        });
        pages.add(w);
        root.addView(w,0,new FrameLayout.LayoutParams(-1,-1));
        return w;
    }

    // Existing server permission and mobile export guards remain authoritative.
    // No native JavaScript interface is exposed. The message port is scoped to the EHS origin.
    private void download(WebView view,String url,String disposition,String mime,long length) {
        if(view!=active() || !trusted(view.getUrl()) || downloading || pendingSave!=null || fileCallback!=null) return;
        String type=mime==null?"":mime.toLowerCase(java.util.Locale.ROOT).split(";")[0].trim();
        String name=URLUtil.guessFileName(url,disposition,mime);
        String lower=name.toLowerCase(java.util.Locale.ROOT);
        if(lower.matches(".*\\.(xlsx?|xlsm|csv|tsv|ods|json|zip)$") || type.contains("spreadsheet") || type.contains("excel") || type.contains("csv")) {
            note("모바일 엑셀·CSV 및 데이터 내보내기는 제한됩니다."); return;
        }
        if(!(trusted(url) || url.startsWith("blob:https://"+HOST+"/")) || length>MAX_BYTES) {
            note("허용된 PDF·사진 파일만 저장할 수 있습니다."); return;
        }
        downloading=true;
        final String nonce=java.util.UUID.randomUUID().toString();
        final WebMessagePort[] ports=view.createWebMessageChannel();
        final StringBuilder encoded=new StringBuilder();
        final boolean[] finished={false};
        final Runnable stop=()->{
            if(finished[0]) return;
            finished[0]=true; downloading=false;
            try{ports[0].close();}catch(Exception ignored){}
        };
        handler.postDelayed(()->{if(!finished[0]){stop.run();note("파일 읽기 시간이 초과되었습니다.");}},45000);
        ports[0].setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
            @Override public void onMessage(WebMessagePort port,WebMessage message){
                if(finished[0])return;
                if(view!=active() || !trusted(view.getUrl())){stop.run();return;}
                String d=message.getData();
                if(d==null){stop.run();return;}
                if(d.startsWith("D:")){
                    if(encoded.length()+d.length()>((MAX_BYTES+2L)/3L)*4L+8){stop.run();note("파일 크기 제한을 초과했습니다.");return;}
                    encoded.append(d.substring(2));return;
                }
                if(!d.equals("END")){stop.run();note("PDF·사진 파일을 읽을 수 없습니다.");return;}
                stop.run();
                try {
                    byte[] bytes=Base64.decode(encoded.toString(),Base64.DEFAULT);
                    if(bytes.length>MAX_BYTES)throw new IllegalArgumentException();
                    String actual=detect(bytes);
                    if(actual==null){note("PDF·사진 외 파일은 저장할 수 없습니다.");return;}
                    String ext=actual.equals("application/pdf")?".pdf":actual.equals("image/jpeg")?".jpg":actual.equals("image/png")?".png":actual.equals("image/gif")?".gif":".webp";
                    String clean=name.replaceAll("[^\\p{L}\\p{N}._ -]","_");
                    if(!clean.toLowerCase(java.util.Locale.ROOT).endsWith(ext))clean="HanyangEHS-"+System.currentTimeMillis()+ext;
                    pendingSave=bytes;
                    Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType(actual);intent.putExtra(Intent.EXTRA_TITLE,clean);
                    startActivityForResult(intent,SAVE_FILE);
                }catch(Exception ex){pendingSave=null;note("파일 저장을 시작할 수 없습니다.");}
            }
        });
        String js="(function(){const key="+JSONObject.quote(nonce)+",url="+JSONObject.quote(url)+";const listen=async function(e){if(e.data!==key||!e.ports||!e.ports[0])return;window.removeEventListener('message',listen);const p=e.ports[0];try{const r=await fetch(url,{credentials:'same-origin',redirect:'error'});if(!r.ok)throw 0;const b=await r.blob();if(b.size>"+MAX_BYTES+")throw 0;const reader=new FileReader();reader.onload=()=>{try{const v=String(reader.result).split(',')[1];for(let i=0;i<v.length;i+=65536)p.postMessage('D:'+v.slice(i,i+65536));p.postMessage('END')}catch(_){p.postMessage('ERR')}};reader.onerror=()=>p.postMessage('ERR');reader.readAsDataURL(b)}catch(_){p.postMessage('ERR')}};window.addEventListener('message',listen);setTimeout(()=>window.removeEventListener('message',listen),45000);return true})()";
        view.evaluateJavascript(js,result->{
            if(finished[0])return;
            if(!"true".equals(result)||!trusted(view.getUrl())){stop.run();return;}
            try{view.postWebMessage(new WebMessage(nonce,new WebMessagePort[]{ports[1]}),Uri.parse("https://"+HOST));}
            catch(Exception ex){stop.run();note("파일 전달을 시작할 수 없습니다.");}
        });
    }
    private static String detect(byte[] b){
        if(b.length<12)return null;
        if(b[0]=='%'&&b[1]=='P'&&b[2]=='D'&&b[3]=='F'&&b[4]=='-')return "application/pdf";
        if((b[0]&255)==255&&(b[1]&255)==216&&(b[2]&255)==255)return "image/jpeg";
        if((b[0]&255)==137&&b[1]=='P'&&b[2]=='N'&&b[3]=='G'&&b[4]==13&&b[5]==10&&b[6]==26&&b[7]==10)return "image/png";
        if(b[0]=='G'&&b[1]=='I'&&b[2]=='F'&&b[3]=='8'&&(b[4]=='7'||b[4]=='9')&&b[5]=='a')return "image/gif";
        if(b[0]=='R'&&b[1]=='I'&&b[2]=='F'&&b[3]=='F'&&b[8]=='W'&&b[9]=='E'&&b[10]=='B'&&b[11]=='P')return "image/webp";
        return null;
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==PICK_FILE){
            ValueCallback<Uri[]> cb=fileCallback;fileCallback=null;
            if(cb==null)return;
            Uri[] selected=WebChromeClient.FileChooserParams.parseResult(result,data);
            if(selected!=null)for(Uri u:selected)if(u==null||!"content".equals(u.getScheme())){selected=null;break;}
            cb.onReceiveValue(selected);return;
        }
        if(request==SAVE_FILE){
            final byte[] bytes=pendingSave;pendingSave=null;
            final Uri dest=data==null?null:data.getData();
            if(result!=RESULT_OK||bytes==null||dest==null||!"content".equals(dest.getScheme()))return;
            new Thread(()->{
                boolean ok=false;
                try(OutputStream out=getContentResolver().openOutputStream(dest,"w")){if(out!=null){out.write(bytes);ok=true;}}catch(Exception ignored){}
                final boolean saved=ok;runOnUiThread(()->note(saved?"파일을 저장했습니다.":"파일 저장에 실패했습니다."));
            }).start();
        }
    }

    private void closePage() {
        WebView v=pages.remove(pages.size()-1);
        root.removeView(v); v.stopLoading(); v.destroy();
        active().setVisibility(View.VISIBLE);
        errorPanel.setVisibility(View.GONE); progress.setVisibility(View.GONE);
    }
    private static boolean isPortal(String url) {
        try {
            String path=new URI(url).getPath();
            return BASE.equals(path)|| (BASE+"index.html").equals(path);
        } catch(Exception e){ return false; }
    }
    private void showExitDialog(JsResult result) {
        if(isFinishing() || isDestroyed() || (exitDialog!=null&&exitDialog.isShowing())) {
            if(result!=null)result.cancel();
            return;
        }
        // Cancel the web confirmation before closing the Android task: never allow
        // the old portal JavaScript to run history.back() on acceptance.
        final Runnable cancelWeb=()->{if(result!=null)result.cancel();};
        AlertDialog dialog=new AlertDialog.Builder(this)
            .setMessage("한양EHS 앱을 종료하시겠습니까?")
            .setNegativeButton("취소",(d,i)->cancelWeb.run())
            .setPositiveButton("종료",(d,i)->{cancelWeb.run();finishAndRemoveTask();})
            .setOnCancelListener(d->cancelWeb.run()).create();
        exitDialog=dialog;
        if(dialog.getWindow()!=null)dialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->{if(exitDialog==dialog)exitDialog=null;});
        dialog.show();
    }
    @Override public void onBackPressed() {
        WebView v=active();
        if(v==null) { super.onBackPressed(); return; }
        if(errorPanel.getVisibility()==View.VISIBLE) errorPanel.setVisibility(View.GONE);
        if(v.canGoBack()) { v.goBack(); return; }
        if(pages.size()>1) { closePage(); return; }
        showExitDialog(null);
    }
    @Override protected void onPause() { super.onPause(); if(active()!=null) active().onPause(); }
    @Override protected void onResume() { super.onResume(); if(active()!=null) active().onResume(); }
    @Override protected void onDestroy() {
        if(fileCallback!=null){fileCallback.onReceiveValue(null);fileCallback=null;}
        pendingSave=null;handler.removeCallbacksAndMessages(null);
        for(WebView v:pages) { root.removeView(v); v.stopLoading(); v.destroy(); }
        pages.clear(); super.onDestroy();
    }
}
