package com.nutritionapp.mobile;

import static org.junit.Assert.*;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public class ExportFileStoreTest {
    @Rule public TemporaryFolder cache = new TemporaryFolder();

    private static String chunk(String text) { return Base64.encodeToString(text.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP); }

    @Test public void joinsChunksInOrderCopiesToOutputAndKeepsOnlyTheLatestExport() throws Exception {
        ExportFileStore store = new ExportFileStore(cache.getRoot());
        store.begin("nutrition-export.json");
        store.append("nutrition-export.json", chunk("{\"a\":"));
        store.append("nutrition-export.json", chunk("1}"));
        File done = store.finish("nutrition-export.json");
        assertEquals("{\"a\":1}", new String(Files.readAllBytes(done.toPath()), StandardCharsets.UTF_8));
        assertEquals(done, store.resolvePending(null));

        ByteArrayOutputStream destination = new ByteArrayOutputStream();
        ExportFileStore.copy(done, destination);
        assertEquals("{\"a\":1}", destination.toString(StandardCharsets.UTF_8.name()));

        store.begin("nutrition-export-csv.zip");
        assertFalse(done.exists());
        store.discard();
        assertEquals(0, new File(cache.getRoot(), ExportFileStore.DIRECTORY).listFiles().length);
    }

    @Test public void refusesPathsOutsideTheExportFolderAndUnstartedOrEmptyFiles() throws Exception {
        ExportFileStore store = new ExportFileStore(cache.getRoot());
        for (String name : new String[] {"../secrets.db", "a/b.json", "", null, ".hidden"}) {
            try { store.begin(name); fail("accepted " + name); } catch (IOException expected) { /* refused */ }
        }
        try { store.append("never-started.json", chunk("x")); fail("appended to an unstarted export"); } catch (IOException expected) { /* refused */ }
        store.begin("empty.json");
        try { store.finish("empty.json"); fail("finished an empty export"); } catch (IOException expected) { /* refused */ }
    }
}
