package in.lkev.palestra;

/** ocr/native, in the process that reads the photos. */
final class Native {
    static { System.loadLibrary("reader"); }
    private Native() {}

    /** {what was found, as ocr.py says it; the sheet alone or null; the rows}: see read_sheet() in ocr/native/sheet.hpp. */
    static native byte[][] read(byte[] photo, byte[] detector, byte[] body, byte[] hand, byte[] words);
}
