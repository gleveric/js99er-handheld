package net.js99er.handheld;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.util.Log;

/** Hosts the emulator in a WebView and passes the controller to it. */
public class MainActivity extends Activity {

    private static final int PICK_FILES = 1;
    private static final int PICK_FOLDER = 2;
    private static final float DEAD_ZONE = 0.4f;
    private static final float TRIGGER = 0.4f;
    private static final String[] DIRECTIONS = {"UP", "DOWN", "LEFT", "RIGHT"};

    private WebView web;
    private AssetServer server;
    private ValueCallback<Uri[]> fileCallback;
    // Bits in DIRECTIONS order, for the D-pad as keys, D-pad as an axis, left stick and right stick
    private int dpadKeys, dpadHat, leftStick, rightStick;
    private boolean leftTriggerAxis, rightTriggerAxis, leftTriggerKey, rightTriggerKey;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        server = new AssetServer(this);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.setFocusableInTouchMode(true);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setTextZoom(100);
        web.addJavascriptInterface(new Host(this), "AndroidHost");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return server.respond(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith(AssetServer.ORIGIN)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (ActivityNotFoundException e) {
                    toast("No app can open that link");
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                if (!launch(intent, PICK_FILES)) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.d("JS99er", message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(AssetServer.ORIGIN + "/index.html");
        web.requestFocus();
    }

    private boolean launch(Intent intent, int code) {
        try {
            startActivityForResult(intent, code);
            return true;
        } catch (ActivityNotFoundException e) {
            toast("This device has no file picker");
            return false;
        }
    }

    void pickFolder() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        launch(intent, PICK_FOLDER);
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == PICK_FILES && fileCallback != null) {
            Uri[] uris = null;
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    uris = new Uri[clip.getItemCount()];
                    for (int i = 0; i < uris.length; i++) {
                        uris[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(uris);
            fileCallback = null;
        } else if (code == PICK_FOLDER && result == RESULT_OK && data != null && data.getData() != null) {
            server.setFolder(data.getData());
            js("handheldRomsChanged()");
        }
    }

    void js(final String script) {
        web.evaluateJavascript("window.handheldInput&&" + script, null);
    }

    void toast(final String text) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                js("handheldToast(" + org.json.JSONObject.quote(text) + ")");
            }
        });
    }

    // --- Controller ---

    private void send(String button, boolean down) {
        js("handheldInput('" + button + "'," + down + ")");
    }

    private static boolean isPad(InputDevice device) {
        return device != null && (device.supportsSource(InputDevice.SOURCE_GAMEPAD)
            || device.supportsSource(InputDevice.SOURCE_JOYSTICK));
    }

    private static String buttonName(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_BUTTON_A: return "A";
            case KeyEvent.KEYCODE_BUTTON_B: return "B";
            case KeyEvent.KEYCODE_BUTTON_X: return "X";
            case KeyEvent.KEYCODE_BUTTON_Y: return "Y";
            case KeyEvent.KEYCODE_BUTTON_L1: return "L1";
            case KeyEvent.KEYCODE_BUTTON_R1: return "R1";
            case KeyEvent.KEYCODE_BUTTON_THUMBL: return "L3";
            case KeyEvent.KEYCODE_BUTTON_THUMBR: return "R3";
            case KeyEvent.KEYCODE_BUTTON_START: return "START";
            case KeyEvent.KEYCODE_BUTTON_SELECT: return "SELECT";
            case KeyEvent.KEYCODE_BACK: return "BACK";
            default: return null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
        boolean first = event.getRepeatCount() == 0;
        String name = buttonName(code);
        if (name != null) {
            if (first) {
                send(name, down);
            }
            return true;
        }
        if (code == KeyEvent.KEYCODE_BUTTON_L2 || code == KeyEvent.KEYCODE_BUTTON_R2) {
            if (first) {
                if (code == KeyEvent.KEYCODE_BUTTON_L2) {
                    setLeftTrigger(down, leftTriggerAxis);
                } else {
                    setRightTrigger(down, rightTriggerAxis);
                }
            }
            return true;
        }
        if (code >= KeyEvent.KEYCODE_DPAD_UP && code <= KeyEvent.KEYCODE_DPAD_RIGHT && isPad(event.getDevice())) {
            if (first) {
                int bit = 1 << (code - KeyEvent.KEYCODE_DPAD_UP); // The key codes are in DIRECTIONS order
                setDpad(down ? dpadKeys | bit : dpadKeys & ~bit, dpadHat);
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if (event.isFromSource(InputDevice.SOURCE_JOYSTICK) && event.getAction() == MotionEvent.ACTION_MOVE) {
            float hatX = event.getAxisValue(MotionEvent.AXIS_HAT_X);
            float hatY = event.getAxisValue(MotionEvent.AXIS_HAT_Y);
            setDpad(dpadKeys, (hatY < -.5f ? 1 : 0) | (hatY > .5f ? 2 : 0) | (hatX < -.5f ? 4 : 0) | (hatX > .5f ? 8 : 0));
            leftStick = change("LSTICK", leftStick,
                directions(event.getAxisValue(MotionEvent.AXIS_X), event.getAxisValue(MotionEvent.AXIS_Y)));
            rightStick = change("RSTICK", rightStick,
                directions(event.getAxisValue(MotionEvent.AXIS_Z), event.getAxisValue(MotionEvent.AXIS_RZ)));
            setLeftTrigger(leftTriggerKey, Math.max(event.getAxisValue(MotionEvent.AXIS_LTRIGGER),
                event.getAxisValue(MotionEvent.AXIS_BRAKE)) > TRIGGER);
            setRightTrigger(rightTriggerKey, Math.max(event.getAxisValue(MotionEvent.AXIS_RTRIGGER),
                event.getAxisValue(MotionEvent.AXIS_GAS)) > TRIGGER);
            return true;
        }
        return super.dispatchGenericMotionEvent(event);
    }

    /** Turns a stick position into one of eight directions, like the TI's digital joystick. */
    static int directions(float x, float y) {
        if (x * x + y * y < DEAD_ZONE * DEAD_ZONE) {
            return 0;
        }
        double limit = Math.sin(Math.PI / 8) * Math.hypot(x, y);
        return (y < -limit ? 1 : 0) | (y > limit ? 2 : 0) | (x < -limit ? 4 : 0) | (x > limit ? 8 : 0);
    }

    private int change(String group, int before, int after) {
        for (int i = 0; i < 4; i++) {
            if (((before ^ after) >> i & 1) != 0) {
                send(group + "_" + DIRECTIONS[i], (after >> i & 1) != 0);
            }
        }
        return after;
    }

    private void setDpad(int keys, int hat) {
        int before = dpadKeys | dpadHat;
        dpadKeys = keys;
        dpadHat = hat;
        change("DPAD", before, keys | hat);
    }

    // Many pads report a trigger both as a key and as an axis
    private void setLeftTrigger(boolean key, boolean axis) {
        boolean before = leftTriggerKey || leftTriggerAxis;
        leftTriggerKey = key;
        leftTriggerAxis = axis;
        if (before != (key || axis)) {
            send("L2", !before);
        }
    }

    private void setRightTrigger(boolean key, boolean axis) {
        boolean before = rightTriggerKey || rightTriggerAxis;
        rightTriggerKey = key;
        rightTriggerAxis = axis;
        if (before != (key || axis)) {
            send("R2", !before);
        }
    }

    // --- Lifecycle ---

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        } else {
            dpadKeys = dpadHat = leftStick = rightStick = 0;
            leftTriggerAxis = rightTriggerAxis = leftTriggerKey = rightTriggerKey = false;
            js("handheldReleaseAll()");
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        js("handheldSuspend(true)");
        web.onPause();
        web.pauseTimers();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.resumeTimers();
        web.onResume();
        js("handheldSuspend(false)");
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
