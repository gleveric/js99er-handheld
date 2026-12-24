package net.js99er.handheld;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Log;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Answers the page's requests from the APK and from the ROM folder that the person chose. */
class AssetServer {

    // Android reserves this domain for in-app content, so it never reaches the network
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int MAX_DEPTH = 4;
    private static final int MAX_FILES = 5000;

    private final Context context;

    AssetServer(Context context) {
        this.context = context.getApplicationContext();
    }

    void setFolder(Uri folder) {
        try {
            context.getContentResolver().takePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException e) {
            Log.w("JS99er", "Folder access will not outlast this session", e);
        }
        context.getSharedPreferences("host", 0).edit().putString("folder", folder.toString()).apply();
    }

    private Uri folder() {
        String folder = context.getSharedPreferences("host", 0).getString("folder", null);
        return folder == null ? null : Uri.parse(folder);
    }

    WebResourceResponse respond(Uri url) {
        if (!url.toString().startsWith(ORIGIN + "/")) {
            return null;
        }
        String path = url.getPath().substring(1);
        try {
            if (path.equals("_host/roms.json")) {
                JSONArray files = new JSONArray();
                Uri folder = folder();
                if (folder != null) {
                    list(folder, DocumentsContract.getTreeDocumentId(folder), 0, files);
                }
                return response("application/json", new ByteArrayInputStream(files.toString().getBytes("UTF-8")));
            }
            if (path.equals("_host/rom")) {
                Uri file = DocumentsContract.buildDocumentUriUsingTree(folder(), url.getQueryParameter("id"));
                return response("application/octet-stream", context.getContentResolver().openInputStream(file));
            }
            return response(mimeType(path), context.getAssets().open("www/" + (path.isEmpty() ? "index.html" : path)));
        } catch (Exception e) {
            Log.w("JS99er", "Can't serve " + path, e);
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(),
                new ByteArrayInputStream(new byte[0]));
        }
    }

    private void list(Uri tree, String directory, int depth, JSONArray files) throws Exception {
        ContentResolver resolver = context.getContentResolver();
        Cursor cursor = resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, directory),
            new String[]{Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE}, null, null, null);
        if (cursor == null) {
            return;
        }
        try {
            while (cursor.moveToNext() && files.length() < MAX_FILES) {
                String id = cursor.getString(0);
                String name = cursor.getString(1);
                if (name == null) {
                    continue;
                }
                if (Document.MIME_TYPE_DIR.equals(cursor.getString(2))) {
                    if (depth < MAX_DEPTH) {
                        list(tree, id, depth + 1, files);
                    }
                } else if (name.toLowerCase(Locale.ROOT).matches(".*\\.(rpk|zip|bin|dsk)")) {
                    files.put(new JSONObject().put("id", id).put("name", name));
                }
            }
        } finally {
            cursor.close();
        }
    }

    private static WebResourceResponse response(String type, InputStream body) throws IOException {
        if (body == null) {
            throw new IOException("No content");
        }
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Cache-Control", "no-store");
        boolean text = type.startsWith("text/") || type.endsWith("json") || type.endsWith("javascript");
        return new WebResourceResponse(type, text ? "utf-8" : null, 200, "OK", headers, body);
    }

    private static String mimeType(String path) {
        String extension = path.substring(path.lastIndexOf('.') + 1);
        switch (extension) {
            case "": case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "wasm": return "application/wasm";
            case "png": return "image/png";
            case "jpg": return "image/jpeg";
            case "svg": return "image/svg+xml";
            default: return "application/octet-stream";
        }
    }
}
