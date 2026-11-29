package com.nutritionapp.mobile;

import android.util.Base64;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.regex.Pattern;

/**
 * Builds a data export file in the app's cache so it can be saved via the system picker or shared.
 * The WebView cannot save a blob: link itself, and an export holds years of diary, so the page
 * passes it over in bounded base64 chunks rather than as one bridge message. Only one export is
 * kept: starting another removes the previous file.
 */
final class ExportFileStore {
    static final String DIRECTORY = "exports";
    private static final Pattern SAFE_NAME = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,80}");
    private final File directory;

    ExportFileStore(File cacheDirectory) { this.directory = new File(cacheDirectory, DIRECTORY); }

    /** Starts an empty export file named {@code name}, replacing any earlier export. */
    File begin(String name) throws IOException {
        File file = file(name);
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Export folder unavailable.");
        File[] earlier = directory.listFiles();
        if (earlier != null) for (File old : earlier) if (!old.delete() && old.exists()) throw new IOException("Earlier export could not be removed.");
        if (!file.createNewFile()) throw new IOException("Export file could not be created.");
        return file;
    }

    /** Appends one base64 chunk to an export that {@link #begin} started. */
    void append(String name, String base64) throws IOException {
        File file = file(name);
        if (!file.isFile()) throw new IOException("Export was not started.");
        byte[] bytes;
        try { bytes = Base64.decode(base64 == null ? "" : base64, Base64.NO_WRAP); }
        catch (IllegalArgumentException invalid) { throw new IOException("Export chunk is not base64.", invalid); }
        try (OutputStream output = new FileOutputStream(file, true)) { output.write(bytes); }
    }

    /** The finished export, for saving or sharing. */
    File finish(String name) throws IOException {
        File file = file(name);
        if (!file.isFile() || file.length() == 0) throw new IOException("Export is empty.");
        return file;
    }

    /**
     * Resolves the staged export file to save. When {@code preferredName} is unavailable (for example
     * after activity recreation), falls back to the single staged export file in the cache folder.
     */
    File resolvePending(String preferredName) throws IOException {
        if (preferredName != null) return finish(preferredName);
        File[] files = directory.listFiles();
        if (files == null || files.length != 1 || !files[0].isFile() || files[0].length() == 0) {
            throw new IOException("Export is empty.");
        }
        return files[0];
    }

    /** Copies {@code source} to {@code destination} using a fixed buffer so memory stays flat. */
    static void copy(File source, OutputStream destination) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        try (InputStream input = new FileInputStream(source)) {
            int read;
            while ((read = input.read(buffer)) != -1) {
                destination.write(buffer, 0, read);
            }
        }
        destination.flush();
    }

    /** Removes the export once it has been shared or abandoned. */
    void discard() {
        File[] files = directory.listFiles();
        if (files != null) for (File file : files) //noinspection ResultOfMethodCallIgnored
            file.delete();
    }

    private File file(String name) throws IOException {
        if (name == null || !SAFE_NAME.matcher(name).matches() || name.contains("..")) throw new IOException("Export name is not allowed.");
        return new File(directory, name);
    }
}
