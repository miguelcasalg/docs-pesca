package io.github.miguelcasalg.docspesca;

import android.app.Activity;
import android.content.Intent;
import android.content.IntentSender;
import android.net.Uri;
import android.provider.MediaStore;
import android.webkit.WebView;

import androidx.core.content.FileProvider;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Foto del carnet: escáner de documentos de ML Kit (recorta y endereza) y, si no está
 * disponible, la cámara normal. Después lee el texto con OCR en el propio móvil.
 * Las imágenes quedan en cache/scan y la web las descarga desde /scan/.
 */
final class CardScanner {
    static final int REQ_SCAN = 4;
    static final int REQ_SCAN_CAMERA = 5;

    private final Activity act;
    private final WebView web;
    private File cameraFile;

    CardScanner(Activity act, WebView web) {
        this.act = act;
        this.web = web;
    }

    static File dir(Activity a) {
        File d = new File(a.getCacheDir(), "scan");
        d.mkdirs();
        return d;
    }

    void start() {
        File[] old = dir(act).listFiles();
        if (old != null) for (File f : old) f.delete();

        GmsDocumentScannerOptions opts = new GmsDocumentScannerOptions.Builder()
                .setGalleryImportAllowed(true)
                .setPageLimit(2) // anverso y reverso
                .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
                .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
                .build();
        GmsDocumentScanner scanner = GmsDocumentScanning.getClient(opts);
        scanner.getStartScanIntent(act)
                .addOnSuccessListener(sender -> {
                    try {
                        act.startIntentSenderForResult(sender, REQ_SCAN, null, 0, 0, 0);
                    } catch (IntentSender.SendIntentException e) {
                        startCamera();
                    }
                })
                .addOnFailureListener(e -> startCamera());
    }

    private void startCamera() {
        try {
            cameraFile = new File(dir(act), "carnet-" + System.currentTimeMillis() + ".jpg");
            Uri uri = FileProvider.getUriForFile(act, act.getPackageName() + ".files", cameraFile);
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            act.startActivityForResult(i, REQ_SCAN_CAMERA);
        } catch (Exception e) {
            deliver(null, "", "No se puede abrir la cámara");
        }
    }

    /** Devuelve true si el resultado era del escáner. */
    boolean onResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQ_SCAN && requestCode != REQ_SCAN_CAMERA) return false;
        if (resultCode != Activity.RESULT_OK) {
            deliver(null, "", "cancel");
            return true;
        }
        List<File> files = new ArrayList<>();
        if (requestCode == REQ_SCAN_CAMERA) {
            if (cameraFile != null && cameraFile.length() > 0) files.add(cameraFile);
        } else {
            GmsDocumentScanningResult r = GmsDocumentScanningResult.fromActivityResultIntent(data);
            if (r != null && r.getPages() != null) {
                long ts = System.currentTimeMillis();
                int n = 0;
                for (GmsDocumentScanningResult.Page p : r.getPages()) {
                    File f = new File(dir(act), "carnet-" + ts + "-" + (++n) + ".jpg");
                    if (copy(p.getImageUri(), f)) files.add(f);
                }
            }
        }
        if (files.isEmpty()) {
            deliver(null, "", "No se obtuvo ninguna imagen");
            return true;
        }
        new Thread(() -> recognize(files)).start();
        return true;
    }

    private void recognize(List<File> files) {
        TextRecognizer rec = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        StringBuilder sb = new StringBuilder();
        for (File f : files) {
            try {
                Text t = Tasks.await(rec.process(InputImage.fromFilePath(act, Uri.fromFile(f))));
                if (sb.length() > 0) sb.append("\n\n");
                sb.append(t.getText());
            } catch (Exception ignored) {
                // si una cara no se puede leer, seguimos con la otra
            }
        }
        rec.close();
        deliver(files, sb.toString(), null);
    }

    private boolean copy(Uri from, File to) {
        try (InputStream in = act.getContentResolver().openInputStream(from);
             OutputStream out = new FileOutputStream(to)) {
            if (in == null) return false;
            byte[] buf = new byte[64 * 1024];
            int r;
            while ((r = in.read(buf)) > 0) out.write(buf, 0, r);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void deliver(List<File> files, String text, String error) {
        try {
            JSONObject o = new JSONObject();
            JSONArray imgs = new JSONArray();
            if (files != null) for (File f : files) imgs.put("/scan/" + f.getName());
            o.put("images", imgs);
            o.put("text", text);
            if (error != null) o.put("error", error);
            String js = "window.onNativeScan && window.onNativeScan(" + o + ")";
            act.runOnUiThread(() -> web.evaluateJavascript(js, null));
        } catch (Exception ignored) {
            // nada que entregar
        }
    }
}
