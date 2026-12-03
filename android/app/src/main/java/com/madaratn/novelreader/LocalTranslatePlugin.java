package com.madaratn.novelreader;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.nl.languageid.LanguageIdentification;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.TranslateRemoteModel;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Translation on the phone itself (ML Kit: the models of Google Translate's offline mode).
 * No request to Google per chapter, so no "too many requests", and no internet once a
 * language is on the phone (about 30 MB, downloaded once). The page uses it when Google's
 * online translation refuses or cannot be reached, or when it is chosen in the reader
 * (src/lib/translate-service.ts). Texts are plain text, one per paragraph.
 */
@CapacitorPlugin(name = "LocalTranslate")
public class LocalTranslatePlugin extends Plugin {
    private final Map<String, Translator> translators = new HashMap<>();

    private interface Done { void source(String lang); }

    /** "zh-CN" -> "zh": ML Kit knows languages, not regions. */
    private static String language(String tag) {
        if (tag == null) return null;
        String base = tag.trim().toLowerCase(Locale.ROOT).split("[-_]")[0];
        if (base.equals("iw")) base = "he";
        return TranslateLanguage.fromLanguageTag(base);
    }

    /** The beginning of the text, enough to tell its language. */
    private static String sample(List<String> texts) {
        StringBuilder b = new StringBuilder();
        for (String t : texts) { if (b.length() > 1200) break; if (!t.trim().isEmpty()) b.append(t).append('\n'); }
        return b.toString();
    }

    @PluginMethod
    public void translate(PluginCall call) {
        final List<String> texts = new ArrayList<>();
        JSArray arr = call.getArray("texts");
        if (arr != null) for (int i = 0; i < arr.length(); i++) texts.add(arr.optString(i, ""));
        final String to = language(call.getString("to", "en"));
        if (to == null) { call.reject("unsupported-language: " + call.getString("to")); return; }
        String from = call.getString("from", "auto");
        Done next = src -> run(call, texts, src, to);
        if (from == null || from.isEmpty() || from.equals("auto")) {
            String s = sample(texts);
            if (s.isEmpty()) { next.source(TranslateLanguage.ENGLISH); return; }
            LanguageIdentification.getClient().identifyLanguage(s)
                .addOnSuccessListener(tag -> { String l = "und".equals(tag) ? null : language(tag); next.source(l != null ? l : TranslateLanguage.ENGLISH); })
                .addOnFailureListener(e -> next.source(TranslateLanguage.ENGLISH));
        } else {
            String src = language(from);
            if (src == null) { call.reject("unsupported-language: " + from); return; }
            next.source(src);
        }
    }

    private void run(PluginCall call, List<String> texts, String src, String to) {
        if (src.equals(to)) { answer(call, texts, src); return; }
        String key = src + ">" + to;
        Translator tr = translators.get(key);
        if (tr == null) {
            tr = Translation.getClient(new TranslatorOptions.Builder().setSourceLanguage(src).setTargetLanguage(to).build());
            translators.put(key, tr);
        }
        final Translator translator = tr;
        RemoteModelManager models = RemoteModelManager.getInstance();
        TranslateRemoteModel a = new TranslateRemoteModel.Builder(src).build(), b = new TranslateRemoteModel.Builder(to).build();
        models.isModelDownloaded(a).continueWithTask(x -> {
            boolean haveA = Boolean.TRUE.equals(x.getResult());
            return models.isModelDownloaded(b).continueWith(y -> haveA && Boolean.TRUE.equals(y.getResult()));
        }).addOnCompleteListener(have -> {
            // The page says it may take a moment (the first time for a language).
            Boolean got = have.isSuccessful() ? have.getResult() : Boolean.FALSE;
            if (!Boolean.TRUE.equals(got)) {
                JSObject d = new JSObject(); d.put("from", src); d.put("to", to);
                notifyListeners("download", d);
            }
            translator.downloadModelIfNeeded(new DownloadConditions.Builder().build())
                .addOnSuccessListener(v -> each(call, translator, texts, 0, new ArrayList<>(), src))
                .addOnFailureListener(e -> call.reject("model-download: " + e.getMessage()));
        });
    }

    private void each(PluginCall call, Translator tr, List<String> texts, int i, List<String> out, String src) {
        if (i >= texts.size()) { answer(call, out, src); return; }
        String text = texts.get(i);
        if (text.trim().isEmpty()) { out.add(text); each(call, tr, texts, i + 1, out, src); return; }
        tr.translate(text)
            .addOnSuccessListener(r -> { out.add(r); each(call, tr, texts, i + 1, out, src); })
            .addOnFailureListener(e -> call.reject("translate: " + e.getMessage()));
    }

    private static void answer(PluginCall call, List<String> texts, String src) {
        JSObject r = new JSObject();
        r.put("texts", new JSArray(texts));
        r.put("from", src);
        call.resolve(r);
    }

    @Override
    protected void handleOnDestroy() {
        for (Translator t : translators.values()) t.close();
        translators.clear();
    }
}
