package com.hadi.chessanalyzer;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Set;
import java.util.UUID;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.PowerManager;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

public class MainActivity extends Activity {
    private WebView web;
    private Process engine;
    private OutputStreamWriter engineIn;
    private Thread engineThread;
    private ValueCallback<Uri[]> fileCallback;
    private PowerManager.WakeLock wakeLock;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(false);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (url.startsWith("file://")) return false;
                // External links (Lichess/Chess.com/Drive OAuth) open in browser
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {}
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest req) {
                runOnUiThread(() -> req.grant(req.getResources()));
            }
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(intent, 42);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        try {
            requestPermissions(new String[]{
                "android.permission.CAMERA",
                "android.permission.BLUETOOTH_CONNECT",
                "android.permission.BLUETOOTH_SCAN"}, 7);
        } catch (Exception ignored) {}
        String shared = extractSharedText(getIntent());
        web.loadUrl("file:///android_asset/index.html");
        if (shared != null && !shared.isEmpty()) {
            final String esc = jsEscape(shared);
            web.postDelayed(() -> web.evaluateJavascript(
                "window.onSharedText && window.onSharedText('" + esc + "')", null), 1500);
        }
    }

    private String extractSharedText(Intent intent) {
        if (intent == null) return null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            return intent.getStringExtra(Intent.EXTRA_TEXT);
        }
        return null;
    }

    private static String jsEscape(String s) {
        return s.replace("\\", "\\\\").replace("'", "\\'")
                .replace("\n", "\\n").replace("\r", "");
    }

    private void js(final String code) {
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    private String engineBinary = "libstockfish.so";
    private static final String NET_NAME = "nn-1a298aa575a0.nnue";
    private static final long NET_SIZE = 98511183L;
    private boolean netDownloading = false;

    private File netFile() { return new File(getFilesDir(), NET_NAME); }

    private boolean netValid() {
        File f = netFile();
        if (!f.exists() || f.length() != NET_SIZE) return false;
        try (FileInputStream in = new FileInputStream(f)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            StringBuilder hex = new StringBuilder();
            for (byte b : md.digest()) hex.append(String.format("%02x", b));
            return hex.toString().startsWith("1a298aa575a0");
        } catch (Exception e) {
            return false;
        }
    }

    // Stockfish 19 net is not embedded (keeps APK small); download it once
    // from the official Stockfish network server into internal storage.
    private synchronized String ensureNetThenStart(String binary) {
        if (netValid()) return launchEngine(binary);
        if (netDownloading) return "downloading-net";
        netDownloading = true;
        new Thread(() -> {
            String[] urls = {
                "https://tests.stockfishchess.org/api/nn/" + NET_NAME,
                "https://github.com/official-stockfish/networks/raw/master/" + NET_NAME
            };
            boolean ok = false;
            for (String u : urls) {
                try {
                    js("window.onNetProgress && window.onNetProgress(0)");
                    HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
                    c.setConnectTimeout(30000);
                    c.setReadTimeout(60000);
                    c.setInstanceFollowRedirects(true);
                    File tmp = new File(getFilesDir(), NET_NAME + ".part");
                    long done = 0;
                    int lastPct = -1;
                    try (InputStream in = c.getInputStream();
                         FileOutputStream out = new FileOutputStream(tmp)) {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            done += n;
                            int pct = (int) (done * 100 / NET_SIZE);
                            if (pct != lastPct) {
                                lastPct = pct;
                                js("window.onNetProgress && window.onNetProgress(" + pct + ")");
                            }
                        }
                    }
                    if (tmp.length() == NET_SIZE && tmp.renameTo(netFile()) && netValid()) {
                        ok = true;
                        break;
                    }
                    tmp.delete();
                } catch (Exception ignored) {}
            }
            synchronized (MainActivity.this) { netDownloading = false; }
            if (ok) {
                js("window.onNetProgress && window.onNetProgress(100)");
                String r;
                synchronized (MainActivity.this) { r = launchEngine(binary); }
                if ("started".equals(r) || "running".equals(r)) {
                    synchronized (MainActivity.this) {
                        try {
                            if (engineIn != null) { engineIn.write("uci\n"); engineIn.flush(); }
                        } catch (Exception ignored) {}
                    }
                }
            } else {
                js("window.onNetError && window.onNetError()");
            }
        }).start();
        return "downloading-net";
    }

    private synchronized String startEngine() { return startEngineNamed(engineBinary); }
    private synchronized String startEngineNamed(String binary) {
        if (engine != null && !binary.equals(engineBinary)) {
            try { if (engineIn != null) { engineIn.write("quit\n"); engineIn.flush(); } } catch (Exception ignored) {}
            engine.destroy(); engine = null; engineIn = null;
        }
        engineBinary = binary;
        if (engine != null) return "running";
        if ("libstockfish.so".equals(binary)) return ensureNetThenStart(binary);
        return launchEngine(binary);
    }

    private synchronized String launchEngine(String binary) {
        if (engine != null) return "running";
        try {
            String path = getApplicationInfo().nativeLibraryDir + "/" + binary;
            File f = new File(path);
            if (!f.exists()) return "error:engine-missing:" + path;
            f.setExecutable(true, false);
            ProcessBuilder pb = new ProcessBuilder(path);
            pb.redirectErrorStream(true);
            pb.directory(getFilesDir());
            engine = pb.start();
            engineIn = new OutputStreamWriter(engine.getOutputStream(), StandardCharsets.UTF_8);
            final BufferedReader out = new BufferedReader(
                new InputStreamReader(engine.getInputStream(), StandardCharsets.UTF_8));
            engineThread = new Thread(() -> {
                try {
                    String line;
                    while ((line = out.readLine()) != null) {
                        js("window.onEngineLine && window.onEngineLine('" + jsEscape(line) + "')");
                    }
                } catch (Exception ignored) {}
                js("window.onEngineExit && window.onEngineExit()");
            });
            engineThread.setDaemon(true);
            engineThread.start();
            return "started";
        } catch (Exception e) {
            return "error:" + e.getMessage();
        }
    }

    public class Bridge {
        @JavascriptInterface
        public String startEngine() { return MainActivity.this.startEngine(); }

        @JavascriptInterface
        public String startEngineNamed(String binary) {
            String safe = "libfairy.so".equals(binary) ? "libfairy.so" : "libstockfish.so";
            return MainActivity.this.startEngineNamed(safe);
        }

        @JavascriptInterface
        public void sendEngine(String cmd) {
            synchronized (MainActivity.this) {
                try {
                    if (engineIn != null) {
                        engineIn.write(cmd + "\n");
                        engineIn.flush();
                    }
                } catch (Exception e) {
                    js("window.onEngineExit && window.onEngineExit()");
                }
            }
        }

        @JavascriptInterface
        public void stopEngine() {
            synchronized (MainActivity.this) {
                try {
                    if (engineIn != null) { engineIn.write("quit\n"); engineIn.flush(); }
                } catch (Exception ignored) {}
                if (engine != null) engine.destroy();
                engine = null; engineIn = null;
            }
        }

        @JavascriptInterface
        public String engineInfo() {
            String path = getApplicationInfo().nativeLibraryDir + "/libstockfish.so";
            File f = new File(path);
            return path + "|" + f.exists() + "|" + f.length() + "|" + f.canExecute();
        }

        @JavascriptInterface
        public void shareText(String title, String text) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_SUBJECT, title);
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, title));
            });
        }

        @JavascriptInterface
        public String saveTextFile(String name, String content) {
            try {
                File dir = getExternalFilesDir(null);
                if (dir == null) dir = getFilesDir();
                File out = new File(dir, name.replaceAll("[^A-Za-z0-9._-]", "_"));
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                }
                return out.getAbsolutePath();
            } catch (Exception e) {
                return "error:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public void openUrl(String url) {
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
                catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void toast(String msg) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show());
        }

        @JavascriptInterface
        public String bluetoothPaired() {
            try {
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                if (adapter == null) return "";
                Set<BluetoothDevice> devices = adapter.getBondedDevices();
                StringBuilder sb = new StringBuilder();
                for (BluetoothDevice d : devices) {
                    if (sb.length() > 0) sb.append("\n");
                    sb.append(d.getName() == null ? "جهاز" : d.getName()).append("|").append(d.getAddress());
                }
                return sb.toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void bluetoothHost() { MainActivity.this.btHost(); }

        @JavascriptInterface
        public void bluetoothJoin(String address) { MainActivity.this.btJoin(address); }

        @JavascriptInterface
        public void bluetoothSend(String uci) { MainActivity.this.btSend(uci); }

        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                android.os.Vibrator v = (android.os.Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v != null) v.vibrate(android.os.VibrationEffect.createOneShot(
                    ms, android.os.VibrationEffect.DEFAULT_AMPLITUDE));
            } catch (Exception ignored) {}
        }
    }

    private static final UUID BT_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private BluetoothSocket btSocket;
    private OutputStream btOut;

    private void btStatus(String msg) {
        js("window.onBluetoothStatus && window.onBluetoothStatus('" + jsEscape(msg) + "')");
    }

    private void btHandle(BluetoothSocket socket) {
        try {
            btSocket = socket;
            btOut = socket.getOutputStream();
            btStatus("اتصل جهاز ثانٍ — العب نقلة وستصل للطرف الآخر عبر زر الإرسال في الواجهة");
            InputStream in = socket.getInputStream();
            BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
            String line;
            while ((line = reader.readLine()) != null) {
                final String move = line.trim();
                if (move.matches("[a-h][1-8][a-h][1-8][qrbn]?")) {
                    js("window.onBluetoothMove && window.onBluetoothMove('" + move + "')");
                }
            }
        } catch (Exception e) {
            btStatus("انقطع اتصال البلوتوث");
        }
    }

    void btHost() {
        new Thread(() -> {
            try {
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                if (adapter == null) { btStatus("لا بلوتوث في هذا الجهاز"); return; }
                btStatus("بانتظار اتصال الجهاز الثاني…");
                BluetoothServerSocket server = adapter.listenUsingRfcommWithServiceRecord("ChessQ2K", BT_UUID);
                BluetoothSocket socket = server.accept();
                server.close();
                btHandle(socket);
            } catch (Exception e) {
                btStatus("تعذرت الاستضافة: " + e.getMessage());
            }
        }).start();
    }

    void btJoin(String address) {
        new Thread(() -> {
            try {
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                BluetoothDevice device = adapter.getRemoteDevice(address);
                btStatus("جارٍ الاتصال بـ " + address + "…");
                BluetoothSocket socket = device.createRfcommSocketToServiceRecord(BT_UUID);
                socket.connect();
                btHandle(socket);
            } catch (Exception e) {
                btStatus("تعذر الاتصال: " + e.getMessage());
            }
        }).start();
    }

    void btSend(String uci) {
        new Thread(() -> {
            try {
                if (btOut != null) { btOut.write((uci + "\n").getBytes(StandardCharsets.UTF_8)); btOut.flush(); }
            } catch (Exception ignored) {}
        }).start();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == 42 && fileCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
            "window.onAndroidBack ? window.onAndroidBack() : false",
            value -> { if (!"true".equals(value)) finish(); });
    }

    @Override
    protected void onDestroy() {
        synchronized (this) {
            try {
                if (engineIn != null) { engineIn.write("quit\n"); engineIn.flush(); }
            } catch (Exception ignored) {}
            if (engine != null) engine.destroy();
        }
        super.onDestroy();
    }
}
