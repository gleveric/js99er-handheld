package net.js99er.handheld;

import android.content.ContentValues;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.OutputStream;

/** Functions that the page can call. */
class Host {

    private final MainActivity activity;

    Host(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void pickFolder() {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                activity.pickFolder();
            }
        });
    }

    @JavascriptInterface
    public void exit() {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                activity.finish();
            }
        });
    }

    /** Saves to the shared Download folder, which needs no permission from Android 10. */
    @JavascriptInterface
    public void saveFile(String name, String base64) {
        try {
            ContentValues values = new ContentValues();
            values.put("_display_name", name);
            values.put("mime_type", "application/octet-stream");
            values.put("relative_path", "Download/JS99er");
            Uri uri = activity.getContentResolver().insert(Uri.parse("content://media/external/downloads"), values);
            OutputStream out = activity.getContentResolver().openOutputStream(uri);
            try {
                out.write(Base64.decode(base64, Base64.DEFAULT));
            } finally {
                out.close();
            }
            activity.toast("Saved to Download/JS99er: " + name);
        } catch (Exception e) {
            activity.toast("Couldn't save " + name + ": " + e.getMessage());
        }
    }
}
